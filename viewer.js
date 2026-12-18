'use strict';
const element = id => document.getElementById(id);
const sharePanel = element('share-panel');
const viewPanel = element('view-panel');
const resetButton = element('reset');
const startShare = element('start-share');
const makeReply = element('make-reply');
const connectButton = element('connect');
const video = element('video');
const status = message => { element('status').textContent = message; };
let current;

function endSession() {
  const previous = current;
  current = null;
  previous?.peer?.close();
  previous?.stream?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  video.hidden = true;
  for (const id of ['invite', 'invite-in', 'reply', 'reply-in']) element(id).value = '';
  for (const id of ['copy-invite', 'copy-reply', 'connect']) element(id).disabled = true;
  startShare.disabled = makeReply.disabled = false;
  sharePanel.hidden = viewPanel.hidden = resetButton.hidden = true;
  status('Choose what this computer will do.');
}

function choose(mode) {
  endSession();
  current = { mode };
  sharePanel.hidden = mode !== 'share';
  viewPanel.hidden = mode !== 'view';
  resetButton.hidden = false;
  status(mode === 'share' ? 'Choose the Thermal Viewer window to start.' : 'Paste the invitation from the camera laptop.');
}

function createPeer(session) {
  const peer = new RTCPeerConnection({ iceServers: [] });
  session.peer = peer;
  peer.addEventListener('connectionstatechange', () => {
    if (current !== session || session.peer !== peer) return;
    if (peer.connectionState === 'connected') status('Connected. The video goes directly between these computers.');
    else if (peer.connectionState === 'connecting') status('Connecting to the other computer…');
    else if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
      status('The direct connection was lost or blocked. Check that the computers can reach each other on the same network, then start a fresh session.');
    }
  });
  return peer;
}

function waitForCandidates(peer) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      peer.removeEventListener('icegatheringstatechange', check);
      reject(new Error('The browser could not gather network addresses. Start a fresh session.'));
    }, 10000);
    function check() {
      if (peer.iceGatheringState !== 'complete') return;
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    peer.addEventListener('icegatheringstatechange', check);
    check();
  });
}

function codeFor(peer) {
  return btoa(JSON.stringify(peer.localDescription));
}

function readCode(value, expectedType) {
  try {
    const code = JSON.parse(atob(value.trim()));
    if (code.type === expectedType && typeof code.sdp === 'string' && code.sdp.startsWith('v=0')) return code;
  } catch { /* Give the same message for invalid and incomplete codes. */ }
  throw new Error('Paste the complete ' + (expectedType === 'offer' ? 'invitation' : 'reply') + ' from the other computer.');
}

async function copyCode(id) {
  const field = element(id);
  try {
    await navigator.clipboard.writeText(field.value);
    status('Code copied.');
  } catch {
    field.focus();
    field.select();
    status('The code is selected. Press Ctrl+C or Command+C to copy it.');
  }
}

element('share-mode').onclick = () => choose('share');
element('view-mode').onclick = () => choose('view');
resetButton.onclick = endSession;
element('copy-invite').onclick = () => void copyCode('invite');
element('copy-reply').onclick = () => void copyCode('reply');

startShare.onclick = async () => {
  const session = current;
  startShare.disabled = true;
  try {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Window sharing requires a current desktop browser on this computer.');
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
    if (session !== current) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    const track = stream.getVideoTracks()[0];
    if (['monitor', 'browser'].includes(track.getSettings().displaySurface)) {
      throw new Error('Select the M256 Thermal Viewer under Window in the browser sharing picker.');
    }
    track.addEventListener('ended', () => {
      if (current === session && session.stream === stream) {
        choose('share');
        status('Window sharing ended. Choose the Thermal Viewer window to reconnect.');
      }
    });
    const peer = createPeer(session);
    peer.addTrack(track, stream);
    await peer.setLocalDescription(await peer.createOffer());
    await waitForCandidates(peer);
    if (current !== session) return;
    element('invite').value = codeFor(peer);
    element('copy-invite').disabled = connectButton.disabled = false;
    status('Send the invitation to the other computer, then paste its reply here.');
  } catch (error) {
    if (current !== session) return;
    session.peer?.close();
    session.stream?.getTracks().forEach(track => track.stop());
    session.stream = session.peer = null;
    startShare.disabled = false;
    status(error.name === 'NotAllowedError' ? 'Window sharing was canceled or blocked. Choose the Thermal Viewer window to try again.' : error.message);
  }
};

makeReply.onclick = async () => {
  const session = current;
  makeReply.disabled = true;
  try {
    const invitation = readCode(element('invite-in').value, 'offer');
    const peer = createPeer(session);
    peer.addEventListener('track', ({ streams }) => {
      if (current !== session) return;
      video.srcObject = streams[0];
      video.hidden = false;
    });
    await peer.setRemoteDescription(invitation);
    await peer.setLocalDescription(await peer.createAnswer());
    await waitForCandidates(peer);
    if (current !== session) return;
    element('reply').value = codeFor(peer);
    element('copy-reply').disabled = false;
    status('Send the reply back to the camera laptop, then click Connect viewer there.');
  } catch (error) {
    if (current !== session) return;
    session.peer?.close();
    session.peer = null;
    makeReply.disabled = false;
    status(error.message);
  }
};

connectButton.onclick = async () => {
  const session = current;
  connectButton.disabled = true;
  try {
    const reply = readCode(element('reply-in').value, 'answer');
    await session.peer.setRemoteDescription(reply);
    if (current === session && session.peer.connectionState !== 'connected') status('Connecting to the other computer…');
  } catch (error) {
    if (current !== session) return;
    connectButton.disabled = false;
    status(error.message);
  }
};
window.addEventListener('pagehide', endSession);
