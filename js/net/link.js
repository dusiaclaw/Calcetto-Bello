// A Link is the game's view of a connection: send objects, receive objects.
// Works over a PeerJS DataConnection or a raw RTCDataChannel.

export function linkFromChannel(dc, pc) {
  const L = makeLink(() => { try { dc.close(); } catch (_) {} try { pc && pc.close(); } catch (_) {} });
  L.send = obj => { if (dc.readyState === 'open') { try { dc.send(JSON.stringify(obj)); } catch (_) {} } };
  dc.onmessage = e => { try { L._emit(JSON.parse(e.data)); } catch (_) {} };
  dc.onclose = () => L._close();
  if (pc) pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') L._close();
  });
  return L;
}

export function linkFromPeer(conn, peer) {
  const L = makeLink(() => { try { conn.close(); } catch (_) {} try { peer && peer.destroy(); } catch (_) {} });
  L.send = obj => { if (conn.open) { try { conn.send(obj); } catch (_) {} } };
  conn.on('data', d => L._emit(typeof d === 'string' ? JSON.parse(d) : d));
  conn.on('close', () => L._close());
  conn.on('error', () => L._close());
  const pc = conn.peerConnection;
  if (pc) pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed') L._close();
  });
  return L;
}

function makeLink(closeFn) {
  const L = {
    onmessage: null, onclose: null, closed: false,
    _emit(m) { if (L.onmessage) L.onmessage(m); },
    _close() { if (L.closed) return; L.closed = true; if (L.onclose) L.onclose(); },
    close() { if (L.closed) return; try { L.send({ t: 'bye' }); } catch (_) {} setTimeout(closeFn, 50); L.closed = true; },
  };
  return L;
}
