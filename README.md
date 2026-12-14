# YouTube Music for Discord

Shows the song you play in YouTube Music on your Discord profile.

Two parts, both on your PC:

- the `extension` folder reads the song from YouTube Music
- this app sends the song to Discord

The extension is separate from Aurora Lyrics. You do not need Aurora Lyrics.

## Get the files

This repo is private. To give it to someone, add them as a collaborator
(**Settings** then **Collaborators**) or use **Code** then **Download ZIP**.

## What you need

- Windows 10 or 11
- The Discord desktop app, open
- Google Chrome or Microsoft Edge
- Node.js 20 or newer

## Setup

The fast way: double-click `setup.bat`. It installs Node.js if needed,
installs the app files, and asks if you want to start the app in the tray.

Or do these steps by hand:

1. In this folder, run once:
   ```
   npm install
   ```
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**,
   and pick the `extension` folder inside this project.
3. Open `config.json`. The included ID works as it is, so keep it.
   If you want another name at the top, make your own application:
   - Open the [Discord Developer Portal](https://discord.com/developers/applications).
   - Click **New Application** and name it **YouTube Music**.
   - Open **General Information**, copy the **Application ID**, and put it in
     `config.json`:
     ```json
     {
       "clientId": "123456789012345678"
     }
     ```
   No bot token or Discord login is needed.
4. Close any copy of the app that is already running (an old window or tray icon).
   Start Discord. Then double-click `start.vbs`.
   The app runs in the tray with no window.

The status shows:

- **YouTube Music** at the top (the Discord app name)
- the song title
- the artist
- the square album cover. Click it to open the song in YouTube Music.
- a progress bar that shows how far the song is

## The app ID is public

The ID in `config.json` is not a secret. It is a public application ID, and
no Discord login or token is used. You can give this app to friends with the
same ID. Everyone sees "YouTube Music" on their card.

## Tray menu

- **Start** and **Stop** the app
- **Open YouTube Music**
- **Open log** (`presence.log` in this folder)
- **Quit**

`start.cmd` runs the app in a window instead. Use it to see errors.

## Test without Discord

```
npm run listen
```

This starts only the local bridge and prints each track. It is the fastest way
to check that the extension is sending.

## If something does not work

- **Nothing shows:** reload the extension, then reload the YouTube Music tab.
  Use `npm run listen` to see if song updates arrive.
- **"Waiting for Discord":** open the Discord desktop app. The app retries every 10 seconds.
- **Chrome asks for local network access:** allow it. The bridge listens only on `127.0.0.1:47833`.
- **Port already in use:** close the other copy of the app.
- **The top name is wrong:** rename the Discord application. The code cannot change that name.
- **Paused music:** the card stays visible with "Paused" and no bar.
- **No cover:** open `presence.log`. It shows the cover link and the result.
- **Music videos:** the picture is a video frame, not a square cover, so small bars can show.

## Notes

- The app only shows YouTube Music. The extension sends only the current song from `music.youtube.com`.
- Song data goes from the extension to this app on your PC, then to Discord.
  The app also asks YouTube's image server for the cover once per song, to check the link.
- The app opens `presence.log` fresh on every run. It shows each song and any Discord error.
- Close the app or quit the tray to stop. The status clears.
- Do not rename `config.json`, `app.ico`, or the `src` folder.

## License

MIT. You can use, change and share this code. See `LICENSE`.
