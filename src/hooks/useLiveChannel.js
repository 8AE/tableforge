import { useCallback, useEffect, useRef, useState } from 'react';
import { createLiveChannelClient } from '../lib/liveChannel.js';
import { shouldAcceptLiveEvent } from '../lib/liveEvent.js';

export function useLiveChannel({ enabled, onEvent, boardId, url = '/api/live', EventSourceImpl = globalThis.EventSource }) {
  const [connected, setConnected] = useState(false);
  const client = useRef(null);
  const receive = useRef(null);
  useEffect(() => {
    receive.current = (event) => {
      if (shouldAcceptLiveEvent(event, boardId)) onEvent?.(event);
    };
  }, [onEvent, boardId]);

  useEffect(() => {
    setConnected(false);
    if (!enabled) return;
    client.current = createLiveChannelClient({
      url, EventSourceImpl, onConnected: setConnected,
      onEvent: (event) => receive.current(event),
    });
    return () => {
      client.current.close();
      client.current = null;
    };
  }, [enabled, url, EventSourceImpl]);

  const publish = useCallback((event) => client.current?.publish(event), []);
  return { connected: enabled && connected, publish };
}
