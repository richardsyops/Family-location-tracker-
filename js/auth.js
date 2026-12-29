import { auth, db } from './firebase.js';

const el = (id) => document.getElementById(id);
const overlay = el('auth-overlay');
const views = {
  loading: el('auth-loading-view'),
  login: el('auth-login-view'),
  waiting: el('auth-waiting-view'),
  rejected: el('auth-rejected-view'),
  error: el('auth-error-view')
};
const form = el('auth-form');
const subtitleEl = el('auth-subtitle');
const nameInput = el('auth-name');
const emailInput = el('auth-email');
const passwordInput = el('auth-password');
const submitBtn = el('auth-submit');
const messageEl = el('auth-message');
const waitingMessage = el('auth-waiting-message');
const retryRequestBtn = el('auth-retry-request');
const toggleBtn = el('auth-toggle');
const forgotBtn = el('auth-forgot');
const approvalErrorMessage = el('auth-error-message');
const approvalRetryBtn = el('auth-retry-check');
const approvalLogoutBtn = el('auth-error-logout');

let mode = 'login';
let signupName = '';

function showView(name) {
  overlay.classList.remove('hidden');
  Object.entries(views).forEach(([key, view]) => view.classList.toggle('hidden', key !== name));
}

function setMode(newMode) {
  mode = newMode;
  const isSignup = mode === 'signup';
  nameInput.classList.toggle('hidden', !isSignup);
  nameInput.required = isSignup;
  forgotBtn.classList.toggle('hidden', isSignup);
  passwordInput.autocomplete = isSignup ? 'new-password' : 'current-password';
  subtitleEl.textContent = isSignup
    ? 'Create an account. An administrator must approve access.'
    : 'Log in to continue';
  submitBtn.textContent = isSignup ? 'Request access' : 'Log in';
  toggleBtn.textContent = isSignup ? 'Already have an account? Log in' : 'New here? Request access';
  messageEl.textContent = '';
}

function friendlyError(error) {
  const messages = {
    'auth/invalid-email': "That email address doesn't look right.",
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/email-already-in-use': 'That email already has an account. Try logging in.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/too-many-requests': 'Too many attempts. Wait a while and try again.',
    'auth/network-request-failed': 'Connection failed. Check your internet.'
  };
  return messages[error.code] || 'Something went wrong. Please try again.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  const name = nameInput.value.trim();

  if (!email || !password || (mode === 'signup' && !name)) {
    messageEl.textContent = 'Complete all required fields.';
    return;
  }
  if (mode === 'signup' && name.length > 40) {
    messageEl.textContent = 'Your name must be 40 characters or fewer.';
    return;
  }

  submitBtn.disabled = true;
  messageEl.textContent = '';
  try {
    if (mode === 'signup') {
      signupName = name;
      const credential = await auth.createUserWithEmailAndPassword(email, password);
      await credential.user.updateProfile({ displayName: name });
    } else {
      await auth.signInWithEmailAndPassword(email, password);
    }
  } catch (error) {
    messageEl.textContent = friendlyError(error);
  } finally {
    submitBtn.disabled = false;
  }
});

toggleBtn.addEventListener('click', () => setMode(mode === 'login' ? 'signup' : 'login'));

forgotBtn.addEventListener('click', async () => {
  const email = emailInput.value.trim();
  if (!email) {
    messageEl.textContent = 'Enter your email first.';
    return;
  }
  try {
    await auth.sendPasswordResetEmail(email);
    messageEl.textContent = 'Password reset link sent. Check your inbox and spam folder.';
  } catch (error) {
    messageEl.textContent = friendlyError(error);
  }
});

['auth-logout-btn', 'auth-rejected-logout-btn'].forEach((id) => {
  el(id).addEventListener('click', () => auth.signOut());
});

async function sendAccessRequest(user) {
  await db.ref('pending/' + user.uid).set({
    name: user.displayName || signupName || (user.email ? user.email.split('@')[0] : 'Unknown'),
    email: user.email || '',
    requestedAt: firebase.database.ServerValue.TIMESTAMP
  });
}

retryRequestBtn.addEventListener('click', async () => {
  const user = auth.currentUser;
  if (!user) return;
  retryRequestBtn.disabled = true;
  waitingMessage.textContent = 'Sending request…';
  try {
    await sendAccessRequest(user);
    waitingMessage.textContent = 'Your request has been sent. An administrator must approve access.';
  } catch (error) {
    console.error('Could not send access request:', error);
    waitingMessage.textContent = 'Request could not be sent. Check your connection and try again.';
  } finally {
    retryRequestBtn.disabled = false;
  }
});

export function showApprovalError(error, onRetry) {
  const detail = error && error.message ? error.message : 'The access check could not be completed.';
  console.error('Access verification unavailable:', error);
  approvalErrorMessage.textContent = 'We could not verify your access. Check your connection or try again. (' + detail + ')';
  showView('error');
  approvalRetryBtn.disabled = false;
  approvalRetryBtn.onclick = async () => {
    approvalRetryBtn.disabled = true;
    try {
      await onRetry();
    } finally {
      approvalRetryBtn.disabled = false;
    }
  };
  approvalLogoutBtn.disabled = false;
  approvalLogoutBtn.onclick = async () => {
    approvalLogoutBtn.disabled = true;
    try {
      await auth.signOut();
      passwordInput.value = '';
      setMode('login');
      showView('login');
    } catch (signOutError) {
      approvalErrorMessage.textContent = 'Could not log out. Check your connection and retry. ' + friendlyError(signOutError);
    } finally {
      approvalLogoutBtn.disabled = false;
    }
  };
}

export function requireApproval(timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    let authUnsubscribe = null;
    let stopWatching = () => {};
    let timeoutId = null;
    let settled = false;
    let requestSent = false;

    const clearTimeoutCheck = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const cleanup = () => {
      clearTimeoutCheck();
      stopWatching();
      stopWatching = () => {};
      if (authUnsubscribe) {
        authUnsubscribe();
        authUnsubscribe = null;
      }
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error instanceof Error ? error : new Error('Firebase access verification failed.'));
    };

    const armTimeout = () => {
      clearTimeoutCheck();
      timeoutId = setTimeout(() => {
        fail(new Error('Access verification timed out after ' + Math.round(timeoutMs / 1000) + ' seconds.'));
      }, timeoutMs);
    };

    const finish = (user) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(user);
    };

    setMode('login');
    // Keep the usable login form visible while Firebase restores auth state.
    // A slow onAuthStateChanged callback must never trap logged-out users on a spinner.
    showView('login');
    armTimeout();

    try {
      authUnsubscribe = auth.onAuthStateChanged((user) => {
        if (settled) return;
        stopWatching();
        stopWatching = () => {};
        requestSent = false;

        if (!user) {
          clearTimeoutCheck();
          passwordInput.value = '';
          showView('login');
          return;
        }

        showView('loading');
        armTimeout();
        const approvedRef = db.ref('approved/' + user.uid);
        const rejectedRef = db.ref('rejected/' + user.uid);
        let approvedLoaded = false;
        let rejectedLoaded = false;
        let isApproved = false;
        let isRejected = false;

        const onError = (error) => fail(error);

        const updateGate = () => {
          if (settled || !approvedLoaded || !rejectedLoaded) return;

          if (isApproved) {
            overlay.classList.add('hidden');
            finish(user);
            return;
          }

          if (isRejected) {
            showView('rejected');
            return;
          }

          showView('waiting');
          if (!requestSent) {
            requestSent = true;
            waitingMessage.textContent = 'Sending your access request…';
            sendAccessRequest(user).then(() => {
              waitingMessage.textContent = 'Your request has been sent. An administrator must approve access.';
            }).catch((error) => {
              requestSent = false;
              console.error('Could not send access request:', error);
              waitingMessage.textContent = 'Request could not be sent. Use the retry button.';
            });
          }
        };

        const onApproved = (snapshot) => {
          if (settled) return;
          isApproved = snapshot.val() === true;
          approvedLoaded = true;
          updateGate();
        };

        const onRejected = (snapshot) => {
          if (settled) return;
          isRejected = Boolean(snapshot.val());
          rejectedLoaded = true;
          updateGate();
        };

        try {
          approvedRef.on('value', onApproved, onError);
          rejectedRef.on('value', onRejected, onError);
          stopWatching = () => {
            approvedRef.off('value', onApproved);
            rejectedRef.off('value', onRejected);
          };
        } catch (error) {
          fail(error);
        }
      }, fail);
    } catch (error) {
      fail(error);
    }
  });
}
