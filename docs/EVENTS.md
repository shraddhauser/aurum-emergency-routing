# Socket.io events

Every event on the hub, traced from the code. The hub is the Socket.io server
in `backend/api/app.js` (`createSocketServer`); all browser listeners are in
`frontend/src/hooks/useStore.js` (`initStore`).

**Direction:** C→S = a browser sends it to the hub. S→all = the hub broadcasts
it to every connected client (`io.emit`). The ML engine has no socket
connection: it asks the hub to broadcast by calling
`POST /api/internal/broadcast` with `{ event, payload }` and the shared
`X-Internal-Token`. Only `routing:decision`, `roadblock:added`,
`mce:triggered` and `message` are accepted there.

| Event | Direction | Payload | Emitted by | Listened to by |
|---|---|---|---|---|
| `ambulance:location` | C→S | `{ ambulance_id, lat, lng }` | Ambulance app, `updateAmbulanceLocation()` when the socket is connected (otherwise it falls back to `PUT /api/ambulances/:id/location`) | Hub: validated (`ambulance_id` 1 to 64 chars, lat/lng in range); valid messages are re-broadcast as `ambulance:location_broadcast` with only those three fields, invalid ones are dropped |
| `ambulance:location_broadcast` | S→all | `{ ambulance_id, lat, lng, route? }` where `route` is `[[lng, lat], …]` | Hub relay of `ambulance:location`; `PUT /api/ambulances/:id/location`; Sim_01 animation steps (with `route` at T+15 s to redraw the line) | All apps: `updateAmbulanceLocation()` moves the marker |
| `vitals:update` | S→all | `{ patient_id, vitals }`; `vitals` is the inserted `vitals_stream` row (`heart_rate`, `systolic_bp`, `diastolic_bp`, `spo2`, `respiratory_rate`, `temperature`, `gcs_score`, `source`, …) | `POST /api/patients/:id/vitals` (the patient monitor posts every 3 s) | All apps: `pushVitals()` |
| `hospital:status_update` | S→all | Usually the full `hospitals` row after an update. Sim_01 arrival (T+36 s) sends `{ id: "H-01", message }` instead. | `PUT /api/hospitals/:id/resources`; Sim_01 arrival | All apps: merged into the hospital with the same `id` |
| `routing:decision` | S→all | **Two shapes.** From the ML engine: `{ patient_id, patient_code, routed_to_hospital_id, hospital_name, survivability_score, all_hospitals_scored, shap_explanation }`. From Sim_01 (T+2 s): `{ sim_id, ambulance: { …, route }, patient, assigned_hospital }` | ML `POST /ml/route` (via internal broadcast); Sim_01 | All apps: `addRoutingEvent()`, `updatePatientRouting()` and an "Incoming Dispatch" notification. With the Sim_01 shape, `patient_id` and `routed_to_hospital_id` are undefined, so only the event log and notification update. |
| `routing:reroute` | S→all | `{ sim_id, reason, new_assigned_hospital, patient, ambulance: { …, route, lat, lng } }` | Sim_01 at T+25 s | All apps: `addRoutingEvent()` and a `critical` "ROUTE CHANGED" notification, which opens the driver's reroute modal. (This listener was missing in the hackathon snapshot and was restored; see ENGINEERING_LOG REV-9.) |
| `roadblock:added` | S→all | `{ lat, lng, radius_km }` | ML `POST /api/roadblock` (via internal broadcast) | All apps: `addRoadblock()` and a critical map notification |
| `mce:triggered` | S→all | `{ event_id, patient_ids, assignments: [{ patient_id, hospital_id, hospital_name, transit_min }] }` | ML `POST /ml/mce-route` (via internal broadcast) | All apps: `triggerMCE()` |
| `ambulance:status` | S→all | `{ id, status }` e.g. `{ id: "AMB-002", status: "EN_ROUTE" }` | Sim_01 at T+15 s | **No listener.** |
| `message` | S→all | `{ type: "NEW_DISPATCH", data: { patient_id, lat, lng, prediction, routed_to, hospital_id, transit_time_min, severity } }` | ML `POST /api/dispatch` (via internal broadcast) | **No listener** in the routed apps. |
| `connect` / `disconnect` | built in | n/a | Socket.io | Browser: sets `isConnected`. Hub: logs. |

## Sim_01 timeline

From `backend/api/simEngine.js`; checked by `backend/api/tests/sim.test.js`.

| Time | Events |
|---|---|
| T+0 s | `POST /api/sim/01/start` |
| T+2 s | `routing:decision` (to Jehangir, H-02: close, no Cath Lab), then `ambulance:location_broadcast` every ~83 ms for 10 s (to the scene) |
| T+15 s | `ambulance:status` EN_ROUTE, `ambulance:location_broadcast` with the new `route`, then animation toward H-02 |
| T+25 s | `routing:reroute` to Ruby Hall (H-01: has a Cath Lab), animation toward H-01 |
| T+36 s | `hospital:status_update` arrival at H-01; the sim stops itself |

`POST /api/sim/01/stop` cancels everything still pending.

## Known gaps

- Socket clients are not authenticated: any client can connect and send
  `ambulance:location` (it is validated, not authorised).
- Every event goes to every client; there are no rooms.
- The two `routing:decision` shapes should be unified.
