// Serverless connection: the offer and answer are passed as text (shown as QR codes).
// Works offline when both phones are on the same WiFi.
import { linkFromChannel } from './link.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const TAG = 'CB1';

function waitIce(pc, ms = 2500) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

// Keep only the SDP lines WebRTC needs for a data channel, to make the QR smaller.
function slim(sdp) {
  return sdp.split(/\r?\n/).filter(l => l && !/^a=(extmap|rtcp-fb|ssrc|msid)/.test(l)).join('\n');
}
function unslim(s) { return s.split('\n').join('\r\n') + '\r\n'; }

export function encode(kind, sdp) { return TAG + kind + slim(sdp); }
export function decode(text) {
  const t = String(text || '').trim();
  if (!t.startsWith(TAG)) throw new Error('That QR code isn\u2019t from Calcetto Bello.');
  return { kind: t[3], sdp: unslim(t.slice(4)) };
}

/** Host side: create an offer. Returns { text, accept(answerText), close() } and calls onLink. */
export async function createOffer({ onLink, onError }) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const dc = pc.createDataChannel('game', { ordered: true });
  dc.onopen = () => onLink(linkFromChannel(dc, pc));
  await pc.setLocalDescription(await pc.createOffer());
  await waitIce(pc);
  return {
    text: encode('O', pc.localDescription.sdp),
    async accept(answerText) {
      try {
        const { kind, sdp } = decode(answerText);
        if (kind !== 'A') throw new Error('Scan the code shown on your friend\u2019s phone after they scanned yours.');
        await pc.setRemoteDescription({ type: 'answer', sdp });
      } catch (e) { onError && onError(e.message || String(e)); }
    },
    close() { try { pc.close(); } catch (_) {} },
  };
}

/** Guest side: take the host's offer text, return the answer text to show. */
export async function answerOffer(offerText, { onLink, onError }) {
  const { kind, sdp } = decode(offerText);
  if (kind !== 'O') throw new Error('That is a reply code. Scan the host\u2019s first code.');
  const pc = new RTCPeerConnection({ iceServers: ICE });
  pc.ondatachannel = e => { const dc = e.channel; dc.onopen = () => onLink(linkFromChannel(dc, pc)); };
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') onError && onError('Could not connect. Are both phones on the same WiFi?'); });
  await pc.setRemoteDescription({ type: 'offer', sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitIce(pc);
  return { text: encode('A', pc.localDescription.sdp), close() { try { pc.close(); } catch (_) {} } };
}
