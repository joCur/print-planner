# Print Planner

Print Planner turns 3D models you want to print into an ordered print queue. Add a model by pasting its MakerWorld URL or create it by hand, put it in the queue, and keep track of what has been printed.

It is a small, self-hostable web app for hobbyists with one printer.

> **Disclaimer:** Print Planner is an independent open-source project. It is not affiliated with, endorsed by or connected to Bambu Lab or MakerWorld. The MakerWorld import relies on unofficial, undocumented interfaces that may change or stop working at any time. No Bambu account credentials are ever requested or stored.

## Status

Usable and in active development. Each release is published as an image on GitHub Container Registry, `ghcr.io/jocur/print-planner`, tagged with its version and `latest`.

## Quick start with Docker Compose

1. Download `compose.yaml` and `.env.example` from this repository into an empty directory.
2. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET` and `DOWNLOAD_LINK_SECRET`.
3. Start the app:

   ```sh
   docker compose up -d
   ```

4. Open http://localhost:3000.

Database migrations run automatically when the app starts. Data lives in the `db` and `uploads` volumes.

## Set a password from the command line

Without SMTP configured, nobody can reset a forgotten password by email. As the operator, you can set a new password for an account from the command line instead. Run this in the directory with `compose.yaml`:

```sh
docker compose exec app node apps/api/src/set-password.ts user@example.com
```

The command asks for the new password twice without showing it. To pass it without a prompt, for example from a script, pipe it in as the first line of input:

```sh
printf '%s\n' 'the new password' | docker compose exec -T app node apps/api/src/set-password.ts user@example.com
```

Afterwards the user signs in with the new password, and every device that was signed in to the account is signed out. If no account has that email, the command exits with an error and changes nothing.

## Import from the iPhone share sheet

Safari on iOS cannot share to web apps directly, but an iOS Shortcut can hand a MakerWorld link to Print Planner. The app opens the import for any link of the form `https://<your server>/import?url=<MakerWorld URL>`. If the shared text contains more than the link, the first URL in it is used. If you are signed out, you sign in first and the import continues.

To set up the Shortcut:

1. Open the Shortcuts app and create a new shortcut named, for example, "Add to Print Planner".
2. Open the shortcut's details and turn on **Show in Share Sheet**. Under **Receive**, keep only **URLs** and **Text**.
3. Add the action **URL Encode** and set its input to **Shortcut Input**.
4. Add the action **Text** with `https://<your server>/import?url=` followed by the **URL Encoded Text** variable.
5. Add the action **Open URLs** with the **Text** from the previous step as its input.

Now tap **Share** on a model in the MakerWorld app or in Safari and choose the shortcut. The import opens in Safari with the model loaded, ready to pick a print profile.

The same link works as a bookmark or from any other app that can open URLs.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, tests and the workflow, and [docs/architecture.md](docs/architecture.md) for how the app is built.

## License

[MIT](LICENSE)
