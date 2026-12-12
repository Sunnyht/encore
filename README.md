# Encore: your own Spotify companion app

A personal web app that connects to your Spotify account. It has:

- **Player**: a full-screen remote for whatever device Spotify is playing on, with six animated looks (Aura, Waves, Orbit, Vinyl, Pulse, Minimal) coloured from the album art.
- **Playlist maker**: quick starts (On repeat, Forgotten favourites, Decade mix, Artist spotlight…), add from search, liked songs, top songs or playlists, tidy-up tools, then save to Spotify.
- **Smart shuffle**: keeps artists apart, skips what you just heard, and has Rediscover / Favourites / Fresh styles. Plays on your device, queues songs, or saves as a playlist.
- **Stats**: top artists, songs and genres, liked-songs timeline, decades, listening hours and taste shift.
- **Library cleanup**: duplicate liked songs, repeats inside playlists, empty playlists, liked songs that aren't in any playlist, sorting, merging, and an undo history.

No build step and no server code. It's plain HTML, CSS and JavaScript.

## 1. Run it on your computer

```bash
cd "~/Desktop/Spotify Upgrade" && python3 -m http.server 8888 --bind 127.0.0.1
```

Then open **http://127.0.0.1:8888**. Use `127.0.0.1`, not `localhost`, because Spotify rejects `localhost`.

## 2. Create your Spotify developer app (one time)

1. Go to https://developer.spotify.com/dashboard and log in.
2. **Create app**. Use any name and description, and tick **Web API**.
3. Add these **Redirect URIs**:
   - `http://127.0.0.1:8888/` for your computer
   - your https address from step 3, for your phone (e.g. `https://yourname.github.io/encore/`)
4. Copy the **Client ID** into Encore's setup screen.

Spotify's 2026 rules for personal apps:
- The app owner needs **Spotify Premium**.
- Up to 5 other people can use it if you add them under **User Management**.
- Playback controls need an active Spotify device (phone, computer, speaker).
- Songs inside playlists can only be read for playlists you own or collaborate on.
- Play counts, audio analysis and Spotify's recommendations aren't available. Because of that, the visuals follow play and pause rather than the actual beat.

## 3. Put it on your phone

Your phone needs to reach the app over **https**. The easiest free option is GitHub Pages:

1. Create a GitHub repository (e.g. `encore`) and upload everything in this folder.
2. In the repo: **Settings → Pages → Deploy from branch → main / root**.
3. Your app will be at `https://<your-username>.github.io/encore/`. Add that exact address as a Redirect URI in the Spotify dashboard (step 2).
4. On your phone, open that address:
   - **iPhone**: in Safari, tap Share, then **Add to Home Screen**.
   - **Android**: in Chrome, tap ⋮, then **Install app** / **Add to Home screen**.

It then opens full-screen with its own icon, like a normal app. Netlify or Cloudflare Pages work too.

## Files

```
index.html             app page
css/app.css            all styling
js/app.js              navigation, setup and login screens
js/auth.js             Spotify login (PKCE, no secret needed)
js/api.js              Spotify Web API calls
js/store.js            caching, settings, undo backups
js/sources.js          song sources and shuffle logic
js/visuals.js          animated player themes
js/views/*.js          each screen
manifest.webmanifest   + sw.js + icons/  make it installable
```
