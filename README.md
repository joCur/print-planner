# Print Planner

Print Planner turns 3D models you want to print into an ordered print queue. Add a model by pasting its MakerWorld URL or create it by hand, put it in the queue, and keep track of what has been printed.

It is a small, self-hostable web app for hobbyists with one printer.

> **Disclaimer:** Print Planner is an independent open-source project. It is not affiliated with, endorsed by or connected to Bambu Lab or MakerWorld. The MakerWorld import relies on unofficial, undocumented interfaces that may change or stop working at any time. No Bambu account credentials are ever requested or stored.

## Status

Early development. No features are usable yet.

## Quick start with Docker Compose

1. Download `compose.yaml` and `.env.example` from this repository into an empty directory.
2. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`.
3. Start the app:

   ```sh
   docker compose up -d
   ```

4. Open http://localhost:3000.

Database migrations run automatically when the app starts. Data lives in the `db` and `uploads` volumes.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, tests and the workflow, and [docs/architecture.md](docs/architecture.md) for how the app is built.

## License

[MIT](LICENSE)
