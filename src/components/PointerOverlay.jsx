import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { useLiveChannel } from '../hooks/useLiveChannel.js';
import { uid } from '../lib/board.js';
import { LIVE_LASER_STALE_MS } from '../lib/liveEvent.js';
import { applyPointer, classifyPointer, HOLD_MS, pointerBoardId, prunePointers } from '../lib/pointer.js';

export function PointerOverlay({ controller, boardId, active, isGm, stage, playerBoardId, tile, scale }) {
  const [items, setItems] = useState([]);
  const [hidden, setHidden] = useState(document.visibilityState === 'hidden');
  const gesture = useRef(null);
  const lastPoint = useRef(null);
  const tvBoard = pointerBoardId(stage, playerBoardId, hidden);
  const show = (event) => {
    const now = performance.now();
    setItems((previous) => applyPointer(previous, event, now));
  };
  const { publish, connected } = useLiveChannel({
    enabled: isGm || tvBoard === boardId,
    EventSourceImpl: isGm ? null : window.EventSource,
    boardId,
    onEvent: (event) => {
      if (document.visibilityState !== 'hidden') show(event);
    },
  });

  useEffect(() => {
    if (!items.length) return;
    const deadline = Math.min(...items.map((item) => item.expires));
    const timer = setTimeout(() => {
      const now = performance.now();
      setItems((previous) => prunePointers(previous, now));
    }, Math.max(0, Math.ceil(deadline - performance.now())));
    return () => clearTimeout(timer);
  }, [items]);

  function emit(kind, id, point) {
    const event = { kind, id, boardId, ...point, t: Date.now() };
    show(event);
    publish(event);
  }

  function startLaser(press) {
    emit('laser', press.id, press.point);
    // Keep a stationary laser alive even when there are no pointermoves.
    press.heartbeat = setInterval(() => emit('laser', press.id, press.point), LIVE_LASER_STALE_MS / 2);
  }

  function finish(event, point) {
    const press = gesture.current;
    if (!press) return;
    gesture.current = null;
    clearTimeout(press.timer);
    clearInterval(press.heartbeat);
    if (press.target.hasPointerCapture(press.pointerId)) press.target.releasePointerCapture(press.pointerId);
    const kind = event && classifyPointer(event.timeStamp - press.timeStamp, press.distance);
    if (press.heartbeat || kind === 'laser') {
      // The publisher flushes any pending position before the end frame.
      const final = point ?? press.point;
      if (!press.heartbeat || final.x !== press.point.x || final.y !== press.point.y) emit('laser', press.id, final);
      emit('laser-end', press.id, final);
    } else if (kind === 'ping') emit('ping', press.id, point);
  }

  useLayoutEffect(() => {
    if (!active) return;
    const cancel = () => finish();
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [active]);

  useEffect(() => {
    if (isGm) return;
    const visibility = () => {
      const isHidden = document.visibilityState === 'hidden';
      setHidden(isHidden);
      if (isHidden) setItems([]);
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, [isGm]);

  useImperativeHandle(controller, () => ({
    down(event, point) {
      if (gesture.current || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const { pointerId, clientX, clientY, timeStamp } = event;
      const press = { id: uid('p'), pointerId, clientX, clientY, timeStamp, point, distance: 0, target: event.currentTarget };
      lastPoint.current = point;
      gesture.current = press;
      press.timer = setTimeout(() => startLaser(press), HOLD_MS);
    },
    update(event, point) {
      if (!event.isPrimary) return;
      lastPoint.current = point;
      const press = gesture.current;
      if (press?.pointerId !== event.pointerId) return;
      press.distance = Math.max(press.distance, Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY));
      if (event.type === 'pointerup') return finish(event, point);
      press.point = point;
      if (press.heartbeat) emit('laser', press.id, point);
    },
    cancel(pointerId) {
      if (gesture.current?.pointerId === pointerId) finish();
    },
    ping() {
      if (!gesture.current && lastPoint.current) emit('ping', uid('p'), lastPoint.current);
    },
  }));

  return (
    <div className="pointer-overlay" aria-hidden="true" data-connected={isGm ? undefined : connected}>
      {items.map(({ id, kind, x, y }) => (
        <div key={id} className={`pointer-${kind}`} style={{ transform: `translate(${x * tile}px, ${y * tile}px) scale(${1 / scale})` }}>
          {kind === 'ping' && <><span className="ping-ring" /><span className="ping-ring echo" /></>}
          <span className="pointer-dot" />
        </div>
      ))}
    </div>
  );
}
