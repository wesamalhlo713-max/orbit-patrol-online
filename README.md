# Orbit Patrol Online (room multiplayer scaffold)

## Layout

```text
orbitpatrol-online/
├── frontend/
│   └── index.html       # Original game + room UI + in-engine network bridge
└── server/
    ├── package.json
    └── server.js        # WebSocket room relay, 4 slots, ready, host election
```

## Run locally

1. Install Node.js 18 or newer.
2. In `server/`: `npm install`
3. Start the relay: `npm start`
4. Serve `frontend/` from any static host (or `python -m http.server 8000`).
5. In the game, select **Online Room** and set the WebSocket URL to `ws://localhost:8080`.
6. Create a room on device 1; join the displayed five-character code on devices 2–4.

For deployment, host `frontend/` on GitHub Pages or Netlify and deploy `server/` to a Node-capable host. Use a `wss://` URL behind TLS in production. The frontend is static; the relay is not.

## What the bridge hooks

The bridge is inserted inside the original game IIFE so it can access lexical game state.

- `command(p)`: routes local pilot input and host-received remote input; non-host clients sample and send their own pilot frame at 20 Hz (the frame rate is configurable in the bridge).
- `frame(now)`: only the room host advances `tick(d)`; clients render host snapshots.
- `requestPause(id)` / `resumeGame(id)`: clients send requests to the host.
- `respondToRevive(token,id,give)`: client choices are sent to host validation.
- `press(...)`: a non-host client steers only its assigned pilot. Missile and weapon-cycle requests are relayed to the host.
- `netCaptureState()` / `netRestoreState()`: transfers pilots, enemies, bosses, projectiles, pickups, stage timers and revive state. Boss registry functions are reattached by boss name on receipt.
- Room UI: create/join/ready/start/leave and copy-code actions.

The original local controls, weapons, wingmen, shared missiles, personal scores, local Asfoor file picker and local save system remain in the HTML. Asfoor files are not read by the bridge and are never sent to the relay.

## Important integration status / production hardening

This is a working integration baseline, not a production-certified deterministic rollback netcode implementation. The server is intentionally a relay and does not inspect game state. Host migration elects the lowest remaining slot and retains the last received snapshot on the server; the new host is sent that snapshot. The bridge then continues the simulation on the new host.

Before public release, test every boss phase and campaign transition. The game has several closure-scoped transient systems (including pending drops, delayed effects, boss-specific closures, and audio/asset presentation state); the included snapshot covers the main simulation arrays, delayed-drop queue, rescue continuation, campaign timers and major wave state, but is not a byte-for-byte serialization of every closure variable. If a particular transition diverges, add that variable to `netCaptureState()` and `netRestoreState()` at the same time. For a strict competitive implementation, move simulation state into a versioned serializable `WorldState` object and add snapshot sequence numbers, input acknowledgements, server-side rate limits, room expiry, and authenticated room membership.

Pause/revive decisions are host-validated. A room's host should remain connected during a mission; on host loss, migration resumes from the most recent state snapshot (nominally refreshed every 50 ms). Input frames are rate-limited to approximately 30 Hz. Clients display the latest authoritative snapshot and linearly interpolate pilot render positions between 50 ms snapshots. This is visual interpolation only; the host remains the sole collision/simulation authority.

## Two-to-four device test guide

1. **Create/join:** open the static URL on two devices; device 1 creates a room, device 2 joins by code. Mark both Ready and start from host.
2. **Pilot mapping:** verify the lobby assigns P1–P4 in join order and each device controls only its assigned pilot. Test movement, fire and weapon cycle.
3. **Gameplay authority:** defeat enemies, collect food/coins, launch shared missiles and crack supply crates. Confirm scores and wingmen are visible on every device.
4. **Pause:** request pause from a client, resume from the host, then test the 10-second teammate resume rule and 60-second auto-resume.
5. **Revive:** down a pilot and choose Give/Skip from a non-host device. Confirm the host validates donor lives and all clients see the same result.
6. **Disconnect/host swap:** close the host tab during play. The lowest remaining slot should become host and continue from the last relay snapshot.
7. **Reload/reconnect:** briefly disconnect a client and allow the built-in reconnect to reclaim its prior slot when still free; a full page reload loses the in-memory room identity and requires rejoining by code.
8. **Fallback:** stop the relay or choose Local Co-op. The original one-device mode must remain playable.

## Security and deployment notes

- Use HTTPS for the static site and WSS for the relay.
- Configure origin allowlisting, connection quotas, room TTL, message-size/rate limits and abuse monitoring before exposing the relay publicly.
- The server validates slot ownership and clamps input values; it does not accept client-authored game state except from the elected host.
- Never add file-upload messages for Asfoor assets. They are deliberately client-side only.
