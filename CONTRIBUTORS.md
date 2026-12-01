# Contributors

AURUM was built by team **Rapid Grid** for the Google Solution Challenge 2026
and the Ignisia Hackathon (finalist), on 3 and 4 April 2026, in the original
repository `github.com/shraddhauser/AURUM`.

> TODO(Shraddha): confirm each member's full name, GitHub username and role,
> and add anyone missing. The "Areas in git history" column is only what the
> original repository's commits show; on a hackathon team several people
> often commit from one laptop, so it is not a complete record of who built
> what.

| Member | GitHub | Role | Areas in git history (original repo) |
|---|---|---|---|
| Shraddha Pardeshi | [@shraddhauser](https://github.com/shraddhauser) | TODO(Shraddha) | Frontend architecture and light theme; merges of the frontend and backend branches |
| Shreyas Mudholkar | [@Shreyas-cpu](https://github.com/Shreyas-cpu) | TODO(Shraddha) | Architecture diagram and ideation document, research notes, first backend prototype (`backend/main.py`) and frontend scaffold; merged both pull requests. Also the account behind the commits authored "ManishPatil2005" (see below). |
| TODO(Shraddha): Manish Patil? | TODO(Shraddha) | TODO(Shraddha) | Ten commits carry the git author name "ManishPatil2005", but GitHub links all of them to the @Shreyas-cpu account, and several are titled "shreyas did this". They cover most of the backend: the Node API and Socket.io hub, the Sim_01 engine, the ML engine, MCE batch routing, and the patient-monitor UI. Who wrote them needs confirming. |
| TODO(Shraddha): full name | [@prati](https://github.com/prati) | TODO(Shraddha) | Emergency triage intake and routing UI in `App.jsx` |

## Shraddha Pardeshi

TODO(Shraddha): list the specific backend pieces you built (for example
routes, socket events, the sim engine, the ML endpoints). Each item should
be something you can walk an interviewer through.

### This repository (December 2026)

Prepared the clean-history repository from the team snapshot:

- removed committed secrets, `node_modules` and one-off patch scripts
- split the API into `app.js` / `server.js` with an injectable pool
- Docker Compose for all four services, with healthchecks
- request validation with zod
- test suites (Jest, pytest, Vitest) and CI
- fixed bugs found along the way, listed in
  [docs/ENGINEERING_LOG.md](docs/ENGINEERING_LOG.md): the hospital lookup
  query, the dispatch import, the missing `python-multipart`, Sim_01 stop,
  the PuLP 4 break, the APEX text encoding, and the missing reroute listener
- documentation in `docs/`
