/* Embedded in the AUAPW shell. Credentials are held only for an explicit submit. */
const USER_CREATE_ROLES = ['sales', 'staff', 'manager', 'admin'];
const USER_CREATE_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const USER_CREATION = { owner: null, active: null, pending: null };

function manualUserOwner() { return S.user ? sessionIdentity() : null; }
function manualUserAllowed() {
  return S.user?.role === 'admin' && S.meta.userManagement?.canCreate === true && !!getModule('users');
}
function manualUserRoles() {
  const supplied = S.meta.userManagement?.roles;
  return Array.isArray(supplied) ? supplied.filter(role => role && USER_CREATE_ROLES.includes(role.value))
    : USER_CREATE_ROLES.map(value => ({ value, label: value === 'admin' ? 'Administrator' : human(value), description: '' }));
}
function clearUserCreationSession() {
  for (const selector of ['#user-create-password', '#user-create-password-confirm']) {
    const field = $(selector); if (field) field.value = '';
  }
  USER_CREATION.owner = null; USER_CREATION.active = null; USER_CREATION.pending = null;
}
function manualUserCurrent(state) {
  return !!state && manualUserAllowed() && USER_CREATION.owner === manualUserOwner()
    && state.owner === USER_CREATION.owner && (state === USER_CREATION.active || state === USER_CREATION.pending);
}
function clearOwnedUserCreation(state) {
  if (state && (state === USER_CREATION.active || state === USER_CREATION.pending)) clearUserCreationSession();
}
function manualUserActionButton() {
  if (S.user?.role !== 'admin' || !getModule('users')) return '';
  const allowed = manualUserAllowed();
  return '<div class="manual-create-control"><button type="button" class="btn primary" data-user-action="create"'
    + (allowed ? '' : ' disabled aria-describedby="user-creation-unavailable"') + '>'
    + icon('plus') + 'Create user manually</button>'
    + (allowed ? '' : '<span id="user-creation-unavailable" class="label-help">User creation is unavailable until the account service is ready.</span>') + '</div>';
}
function manualUserSignInHelp() {
  return '<p>New users first open <a href="https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/login" target="_blank" rel="noopener noreferrer">AUAPW account sign-in</a>, change their temporary password, and complete any authenticator setup required by company policy. They can then return to this operations portal.</p>';
}
function manualUserDirectoryHelp() {
  if (S.user?.role !== 'admin' || !getModule('users')) return '';
  return '<div class="alert"><div><strong>First sign-in for new users</strong>' + manualUserSignInHelp()
    + '<p>Share the original sign-in details securely. Creating a user does not send an invitation email.</p></div></div>';
}
function manualUserIssue(message, field = '') {
  const error = new Error(message); error.field = field; throw error;
}
function manualUserValues(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || Object.keys(raw).some(key => !['name', 'email', 'role', 'password'].includes(key))) manualUserIssue('The user form contains unsupported fields.');
  if (typeof raw.name !== 'string' || typeof raw.email !== 'string') manualUserIssue('Enter the user name and work email.');
  const name = raw.name.trim(), email = raw.email.trim().toLowerCase();
  if (name.length < 2 || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) manualUserIssue('Enter a name containing 2–120 characters.', 'name');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) manualUserIssue('Enter a valid work email address.', 'email');
  if (!manualUserRoles().some(role => role.value === raw.role)) manualUserIssue('Choose a permitted team role.', 'role');
  const password = raw.password;
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) manualUserIssue('Enter a temporary password containing 12–200 characters.', 'password');
  if ([/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter(pattern => pattern.test(password)).length < 2) manualUserIssue('Use at least two character types: lowercase, uppercase, numbers or symbols.', 'password');
  if (/(.)\1{3}/.test(password)) manualUserIssue('Avoid four identical characters in a row.', 'password');
  const lower = password.toLowerCase(), local = email.split('@')[0];
  if (['auapw', 'password', 'admin', 'qwerty', 'letmein'].some(word => lower.includes(word))
      || local.length >= 3 && lower.includes(local)) manualUserIssue('Avoid company or common password words and the email name in the temporary password.', 'password');
  return { name, email, role: raw.role, password };
}
function openManualUserForm() {
  if (!manualUserAllowed()) { clearUserCreationSession(); toast('Only an authorized administrator can create team users.', true); return; }
  if (USER_CREATION.owner !== manualUserOwner()) clearUserCreationSession();
  USER_CREATION.owner = manualUserOwner();
  if (USER_CREATION.pending) { renderManualUserPending(USER_CREATION.pending); return; }
  const active = { owner: USER_CREATION.owner, values: { name: '', email: '', role: 'sales' }, requestId: null, error: '' };
  USER_CREATION.active = active; renderManualUserForm(active);
}
function renderManualUserForm(active) {
  if (!manualUserCurrent(active)) return;
  const values = active.values, roles = manualUserRoles();
  const body = '<div id="manual-user-entry"><p class="data-summary">Create an individual AUAPW team account for signing in and assigning work.</p>'
    + '<form id="manual-user-create-form" class="stack" autocomplete="off"><div class="form-grid">'
    + '<label class="full" for="user-create-name">Full name<input id="user-create-name" name="name" required minlength="2" maxlength="120" autocomplete="off"' + (active.lockIdentity ? ' readonly' : '') + ' value="' + esc(values.name) + '"></label>'
    + '<label class="full" for="user-create-email">Work email<input id="user-create-email" name="email" type="email" required maxlength="254" autocomplete="off"' + (active.lockIdentity ? ' readonly' : '') + ' value="' + esc(values.email) + '"></label>'
    + '<label class="full" for="user-create-role">Team role<select id="user-create-role" name="role" required' + (active.lockIdentity ? ' disabled' : '') + '>'
    + roles.map(role => '<option value="' + esc(role.value) + '"' + (values.role === role.value ? ' selected' : '') + '>' + esc(role.label || human(role.value)) + '</option>').join('')
    + '</select><span id="user-create-role-help" class="label-help">' + esc(roles.find(role => role.value === values.role)?.description || '') + '</span></label>'
    + '<label class="full" for="user-create-password">Temporary password<input id="user-create-password" name="password" type="password" required minlength="12" maxlength="200" autocomplete="new-password" aria-describedby="user-create-password-help"></label>'
    + '<label class="full" for="user-create-password-confirm">Confirm temporary password<input id="user-create-password-confirm" type="password" required minlength="12" maxlength="200" autocomplete="new-password"></label>'
    + '</div><p id="user-create-password-help" class="label-help">Use 12–200 characters and at least two character types. Avoid company or common words, the email name, and repeated characters.</p>'
    + '<div class="alert"><div><p>The user must change this temporary password at first sign-in and complete any authenticator setup required by company policy. No invitation email is sent.</p>' + manualUserSignInHelp() + '</div></div>'
    + '<div id="user-create-error" role="alert">' + (active.error ? '<div class="alert error"><p>' + esc(active.error) + '</p></div>' : '') + '</div></form></div>';
  showModal('Create user manually', body,
    '<button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" form="manual-user-create-form" class="btn primary">' + icon('users') + 'Create user</button>');
  $('#user-create-password').value = ''; $('#user-create-password-confirm').value = '';
  $('#manual-user-create-form').onsubmit = async event => { event.preventDefault(); await submitManualUserForm(active); };
  $('#user-create-role').onchange = event => {
    if (manualUserCurrent(active)) $('#user-create-role-help').textContent = roles.find(role => role.value === event.target.value)?.description || '';
  };
}
async function submitManualUserForm(active) {
  if (!manualUserCurrent(active)) { clearOwnedUserCreation(active); return; }
  const raw = { name: $('#user-create-name').value, email: $('#user-create-email').value, role: $('#user-create-role').value, password: $('#user-create-password').value };
  try {
    if (raw.password !== $('#user-create-password-confirm').value) manualUserIssue('The temporary passwords do not match.', 'password-confirm');
    const work = beginManualUserSave(active, raw); raw.password = ''; await work;
  } catch (error) {
    raw.password = '';
    if (!manualUserCurrent(active)) return;
    $('#user-create-error').innerHTML = '<div class="alert error"><p>' + esc(error.message) + '</p></div>';
    if (error.field) $('#user-create-' + error.field)?.focus();
  }
}
function manualUserReceiptMatches(receipt, pending) {
  const user = receipt?.user, security = receipt?.security;
  return receipt?.ok === true && receipt.requestId === pending.requestId && typeof user?.id === 'string'
    && user.id.length > 0 && user.id.length <= 200 && !/[\u0000-\u001f\u007f]/.test(user.id)
    && user.name === pending.fields.name && user.email === pending.fields.email && user.role === pending.fields.role
    && (user.is_active === 1 || user.is_active === true) && security?.mustChangePassword === true
    && typeof security.mustEnrolTotp === 'boolean' && security.setupUrl === 'https://auapw-staging.jolly-poetry-b8b3.workers.dev/admin/security';
}
async function finishManualUserSave(receipt, pending) {
  if (!manualUserCurrent(pending)) return;
  const id = receipt.user.id;
  clearUserCreationSession(); closeModal();
  toast(receipt.duplicate === true
    ? 'This user was already created. The password from the original submission is unchanged. First sign in through AUAPW account sign-in, change that temporary password, and complete any required authenticator setup.'
    : 'Team user created. First sign in through AUAPW account sign-in, change the temporary password, and complete any required authenticator setup. Share the sign-in details securely.');
  await navigate('records/users?scope=all&period=all&recordId=' + encodeURIComponent(id));
}
function manualUserSummary(pending) {
  return '<dl class="detail-grid">' + [['Name', pending.fields.name], ['Work email', pending.fields.email], ['Team role', human(pending.fields.role)]]
    .map(pair => '<div class="detail-field"><dt>' + esc(pair[0]) + '</dt><dd>' + esc(pair[1]) + '</dd></div>').join('')
    + '</dl><p class="manual-request-id">Creation reference<span class="mono">' + esc(pending.requestId) + '</span></p>';
}
function renderManualUserPending(pending) {
  if (!manualUserCurrent(pending)) return;
  const busy = ['saving', 'checking'].includes(pending.phase);
  const description = busy ? pending.phase === 'saving' ? 'Creating the team account…' : 'Checking the saved creation result…'
    : 'The account creation has not been confirmed. Check the saved result before submitting another request.';
  showModal('Create user manually', '<div id="manual-user-entry"><p class="data-summary">' + description + '</p>'
    + manualUserSummary(pending) + (pending.message ? '<div class="alert warning" role="status"><p>' + esc(pending.message) + '</p></div>' : '')
    + '<p class="label-help">The temporary password has been cleared from this form. Closing this dialog does not cancel a request already sent; the Team & users directory can be checked afterward.</p></div>',
    '<button type="button" class="btn" data-action="close-modal">Close</button>'
    + (busy ? '<button type="button" class="btn primary" disabled><span class="spinner"></span>' + (pending.phase === 'saving' ? 'Creating user' : 'Checking status') + '</button>'
      : '<button type="button" class="btn primary" data-user-action="check">Check creation status</button>'
        + (pending.canReenter ? '<button type="button" class="btn" data-user-action="reenter">Re-enter password</button>' : '')));
}
function restoreManualUserForm(pending, message, { newRequest = false, lockIdentity = false } = {}) {
  USER_CREATION.pending = null;
  const active = { owner: pending.owner, values: { ...pending.fields }, requestId: newRequest ? null : pending.requestId, lockIdentity, error: message };
  USER_CREATION.active = active; renderManualUserForm(active);
}
function manualUserDenied(error, pending) {
  if (![401, 403].includes(error?.status)) return false;
  if (USER_CREATION.pending !== pending) return true;
  const current = USER_CREATION.pending === pending && USER_CREATION.owner === manualUserOwner();
  clearUserCreationSession();
  if (current && S.user) {
    if (S.meta.userManagement) S.meta.userManagement.canCreate = false;
    closeModal(); toast('User creation is no longer permitted. Refresh the portal to check your account access.', true);
  }
  return true;
}
async function beginManualUserSave(active, raw) {
  if (!manualUserCurrent(active) || USER_CREATION.pending) throw new Error('User creation is not enabled for this account.');
  const values = manualUserValues(raw), requestId = active.requestId || crypto.randomUUID();
  if (active.lockIdentity && ['name', 'email', 'role'].some(key => values[key] !== active.values[key])) throw new Error('Keep the account details unchanged when checking this creation reference.');
  if (!USER_CREATE_UUID.test(requestId)) throw new Error('The creation reference is invalid. Open a new user form.');
  const pending = { owner: active.owner, requestId, fields: { name: values.name, email: values.email, role: values.role }, phase: 'saving', canReenter: false, message: '' };
  USER_CREATION.active = null; USER_CREATION.pending = pending;
  $('#user-create-password').value = ''; $('#user-create-password-confirm').value = '';
  const payload = { requestId, ...values };
  renderManualUserPending(pending);
  try {
    // api serializes the request synchronously before its first await.
    const request = api('/api/admin/users', { method: 'POST', body: payload });
    payload.password = ''; values.password = ''; raw.password = '';
    const receipt = await request;
    if (!manualUserCurrent(pending)) { clearOwnedUserCreation(pending); return; }
    if (!manualUserReceiptMatches(receipt, pending)) throw new Error('The response did not confirm this exact account and creation reference.');
    await finishManualUserSave(receipt, pending);
  } catch (error) {
    payload.password = ''; values.password = ''; raw.password = '';
    if (manualUserDenied(error, pending) || !manualUserCurrent(pending)) { clearOwnedUserCreation(pending); return; }
    if (error.status === 400) { restoreManualUserForm(pending, error.message + ' Re-enter the temporary password after correcting the form.'); return; }
    if (error.status === 409 && error.data?.code === 'USER_EMAIL_EXISTS') {
      restoreManualUserForm(pending, 'An account already uses this email. No existing password or role was changed. Review Team & users or enter a different email.', { newRequest: true }); return;
    }
    pending.phase = 'uncertain'; pending.message = error.message; renderManualUserPending(pending);
  }
}
async function checkManualUserCreation() {
  const pending = USER_CREATION.pending;
  if (!manualUserCurrent(pending)) { clearOwnedUserCreation(pending); return; }
  if (['saving', 'checking'].includes(pending.phase)) return;
  pending.phase = 'checking'; pending.message = ''; pending.canReenter = false; renderManualUserPending(pending);
  try {
    const receipt = await api('/api/admin/users/requests/' + encodeURIComponent(pending.requestId));
    if (!manualUserCurrent(pending)) { clearOwnedUserCreation(pending); return; }
    if (!manualUserReceiptMatches(receipt, pending)) throw new Error('No matching completed account creation was confirmed.');
    await finishManualUserSave(receipt, pending);
  } catch (error) {
    if (manualUserDenied(error, pending) || !manualUserCurrent(pending)) { clearOwnedUserCreation(pending); return; }
    pending.phase = 'uncertain'; pending.canReenter = error.status === 404;
    pending.message = error.status === 404 ? 'No saved creation receipt was found. Check the directory, or re-enter the password to submit using this same creation reference.' : error.message;
    renderManualUserPending(pending);
  }
}
async function handleManualUserAction(action) {
  if (action === 'create') return openManualUserForm();
  if (action === 'check') return checkManualUserCreation();
  const pending = USER_CREATION.pending;
  if (action === 'reenter' && manualUserCurrent(pending) && pending.canReenter && pending.phase === 'uncertain') {
    restoreManualUserForm(pending, 'Re-enter the temporary password. Your name, email, role and creation reference are retained.', { lockIdentity: true });
  }
}
