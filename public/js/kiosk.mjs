import { qrSvg, isOpen, hoursLabel, callId } from './logic.mjs';
import { openChannel, getMedia, createPeer, stopStream, postJson } from './call.mjs';

const el = (id) => document.getElementById(id);
const dialog = el('call-dialog');
const state = { config: null, qr: null, session: null, channel: null, key: '', call: null, phase: 'loading' };

function present(phase, title, message, action, closeLabel = 'Close') {
  state.phase = phase;
  el('dialog-title').textContent = title;
  el('dialog-message').textContent = message;
  el('call').hidden = !action;
  el('call').textContent = action || '';
  el('video-area').hidden = !['ringing', 'connected'].includes(phase);
  el('fallback-qr').hidden = phase !== 'missed' || !state.qr?.text;
  if (!el('fallback-qr').hidden) el('fallback-qr').innerHTML = qrSvg(state.qr.text);
  el('cancel').textContent = closeLabel;
  if (!dialog.open) dialog.showModal();
}

function isRestaurantOpen() {
  return state.config && isOpen(new Date(), state.config.hours, state.config.timeZone);
}

function refreshAvailability() {
  el('availability').textContent = state.session ? 'Video calling available' : 'Video calling unavailable';
}

async function connect() {
  try {
    if (state.channel) await state.channel.close();
    state.channel = null;
    state.session = null;
    const response = await fetch('/api/session?role=kiosk&key=' + encodeURIComponent(state.key));
    const session = await response.json();
    if (!response.ok) throw new Error('Call service unavailable');
    state.channel = await openChannel(session, receive);
    state.session = session;
  } catch {
    state.session = null;
  }
  refreshAvailability();
}

async function initialize() {
  const query = new URLSearchParams(location.search).get('key');
  try {
    if (query) localStorage.setItem('kioskKey', query);
    state.key = query || localStorage.getItem('kioskKey') || '';
  } catch {
    state.key = query || '';
  }
  try {
    const [config, qr] = await Promise.all(
      ['/config.json', '/qr.json'].map((path) => fetch(path, { cache: 'no-store' }).then((r) => r.json())),
    );
    state.config = config;
    state.qr = qr;
    el('menu-qr').innerHTML = qrSvg(qr.menu);
    el('menu-link').href = config.menuUrl;
    el('hours').textContent = 'Hours ' + hoursLabel(config.hours);
  } catch {
    el('availability').textContent = 'Menu information unavailable';
    return;
  }
  await connect();
}

function record(type, extra = {}) {
  if (!state.session) return;
  postJson('/api/event', { key: state.key, type, callId: state.call?.id, ...extra }).catch(() => {});
}

function finish(reason, message) {
  const call = state.call;
  state.call = null;
  if (call) {
    clearInterval(call.ringTimer);
    clearTimeout(call.timeout);
    clearTimeout(call.connectTimeout);
    state.channel?.send({ type: reason === 'ended' ? 'hangup' : 'cancel', callId: call.id, reason, device: 'kiosk' });
    call.peer?.close();
    stopStream(call.stream);
    record(reason, { callId: call.id, seconds: call.connectedAt ? Math.round((Date.now() - call.connectedAt) / 1000) : 0 });
  }
  el('remote').srcObject = null;
  el('self').srcObject = null;
  if (message) present(reason === 'missed' ? 'missed' : 'result', message.title, message.text, '', 'Done');
  else if (dialog.open) dialog.close();
}

async function startCall() {
  const call = { id: callId() };
  state.call = call;
  present('ringing', 'Calling Wings World', 'Please allow camera and microphone access when asked.', '', 'Cancel');
  try {
    call.stream = await getMedia();
  } catch {
    try {
      call.stream = await getMedia({ video: false });
    } catch {
      if (state.call === call) finish('failed', { title: 'Microphone needed', text: 'Allow microphone access and try again.' });
      return;
    }
  }
  if (state.call !== call) return stopStream(call.stream);
  el('self').srcObject = call.stream;
  el('dialog-message').textContent = 'Waiting for a team member to answer.';
  const ring = () => state.channel?.send({ type: 'ring', callId: call.id, at: Date.now() });
  ring();
  call.ringTimer = setInterval(ring, 2500);
  call.timeout = setTimeout(() => finish('missed', { title: 'Nobody answered', text: state.qr?.text ? 'Scan this code to text Wings World.' : 'Please speak to a team member at the counter.' }), state.config.ringSeconds * 1000);
  record('ring');
  postJson('/api/ring', { key: state.key, callId: call.id }).catch(() => {
    if (state.call === call && !call.claimedBy) el('dialog-message').textContent = 'Waiting for a team member. The alert could not be sent.';
  });
}

async function makeOffer(call) {
  call.peer = createPeer({
    iceServers: state.session.iceServers,
    localStream: call.stream,
    onRemoteStream: (stream) => { el('remote').srcObject = stream; },
    onState: (status) => {
      if (state.call !== call) return;
      if (status === 'connected') {
        clearTimeout(call.connectTimeout);
        call.connectedAt = Date.now();
        record('connected', { name: call.name });
        present('connected', 'Connected to Wings World', 'Your video call is live.', '', 'End call');
      } else if (status === 'failed') {
        finish('failed', { title: 'Call disconnected', text: 'Please try again or speak to a team member.' });
      }
    },
  });
  const sdp = await call.peer.offer();
  if (state.call !== call) return;
  state.channel.send({ type: 'offer', callId: call.id, device: call.claimedBy, sdp });
  call.connectTimeout = setTimeout(() => {
    if (state.call === call && !call.connectedAt) finish('failed', { title: 'Could not connect', text: 'Please try the call again.' });
  }, 25000);
}

function receive(message) {
  const call = state.call;
  if (!call || message.callId !== call.id) return;
  if (message.type === 'claim' && !call.claimedBy) {
    call.claimedBy = message.device;
    call.name = message.name || 'Wings World';
    clearInterval(call.ringTimer);
    clearTimeout(call.timeout);
    state.channel.send({ type: 'claimed', callId: call.id, device: call.claimedBy, name: call.name });
    el('dialog-message').textContent = call.name + ' is joining…';
    makeOffer(call).catch(() => {
      if (state.call === call) finish('failed', { title: 'Could not connect', text: 'Please try again.' });
    });
  } else if (message.type === 'answer' && message.device === call.claimedBy) {
    call.peer?.accept(message.sdp).catch(() => {
      if (state.call === call) finish('failed', { title: 'Could not connect', text: 'Please try again.' });
    });
  } else if (message.type === 'hangup' && message.device === call.claimedBy) {
    finish('ended', { title: 'Call ended', text: 'Thank you for calling Wings World.' });
  }
}

el('talk').addEventListener('click', () => {
  if (!isRestaurantOpen()) {
    present('unavailable', 'We’re closed', 'Please check the hours shown above.', '', 'Done');
  } else if (!state.session) {
    present('retry', 'Calling is unavailable', 'Please speak to a team member. You can also try again.', 'Try again');
  } else {
    present('confirm', 'Talk to Wings World?', 'Start a video call with our team.', 'Start video call');
  }
});
el('call').addEventListener('click', async () => {
  if (state.phase === 'confirm') return startCall();
  if (state.phase === 'retry') {
    el('call').disabled = true;
    await connect();
    el('call').disabled = false;
    if (state.session) present('confirm', 'Talk to Wings World?', 'Start a video call with our team.', 'Start video call');
    else el('dialog-message').textContent = 'Calling is still unavailable. Please speak to a team member.';
  }
});
el('cancel').addEventListener('click', () => finish(state.phase === 'connected' ? 'ended' : 'cancelled'));
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  finish(state.phase === 'connected' ? 'ended' : 'cancelled');
});
el('fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
});
initialize();
