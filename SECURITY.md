# Security policy

## Reporting

Please do not open a public issue for security problems. Use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability), or contact the maintainer through the GitHub profile [@Azhu9701](https://github.com/Azhu9701).

Include the version, the platform, and a minimal reproduction. Please avoid including real share links or tokens in the report.

## Scope

- The guest HTTP server and its API (`/api/room/...`).
- Host routes under `/dsh-nearby/api/...` and mobile routes under `/api/dsh-nearby/mobile/...`.
- File uploads, skill and plugin packaging, and installation.
- Optional tunnel/relay handling.

## Known boundaries

- Host routes use DSH's connection admission for Host/Origin checks and browser authentication. Mobile routes and the remote inbox require that authentication. Mobile writes also require the paired device's write permission in the mobile plugin.
- The mobile extension can propose an installation. Approval requires an authenticated DSH Web request. The mobile plugin opens DSH Web for a paired device with management permission. Archive previews and installations validate ZIP entries, and installation verifies the stored file digest before extracting.
- The guest listener checks the room token and its network rules. Room guests cannot list or download items from the remote inbox.
- LAN traffic is plain HTTP; there is no end-to-end encryption.
- A room token is a bearer credential: anyone with the full link can join while the room is open.
- Public tunnel mode exposes the room beyond the local network; treat the link as a secret.
