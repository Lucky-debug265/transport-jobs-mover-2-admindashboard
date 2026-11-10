"""WebSocket connection manager and helpers."""
import asyncio
import logging
from typing import Dict, Optional
from fastapi import WebSocket

logger = logging.getLogger(__name__)


class WSConnectionManager:
    def __init__(self):
        self.rooms: Dict[str, set] = {}
        self._lock = asyncio.Lock()

    async def connect(self, room: str, websocket: WebSocket):
        await websocket.accept()
        async with self._lock:
            self.rooms.setdefault(room, set()).add(websocket)

    async def disconnect(self, room: str, websocket: WebSocket):
        async with self._lock:
            if room in self.rooms:
                self.rooms[room].discard(websocket)
                if not self.rooms[room]:
                    self.rooms.pop(room, None)

    async def broadcast(self, room: str, payload: dict):
        """Fire-and-forget broadcast. Never raises — dropped sockets are pruned."""
        conns = list(self.rooms.get(room, ()))
        if not conns:
            return
        dead = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self.rooms.get(room, set()).discard(ws)


# Singleton instance used across the entire app.
ws_manager: WSConnectionManager = WSConnectionManager()
