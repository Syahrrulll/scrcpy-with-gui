# ScrcpyHub

ScrcpyHub is a local web panel for controlling an Android phone from a Windows PC. It runs on top of the official scrcpy 3.3.4 build for Windows and adb 1.0.41, both included in this folder, so the phone needs only USB debugging and no app.

The interface is in Bahasa Indonesia, with an English switch in Settings.

## Start it

1. Install [Node.js](https://nodejs.org) 18 or newer.
2. On the phone, turn on USB debugging in Developer options and connect it with a cable. Accept the "Allow USB debugging" prompt on the phone.
3. Double-click `ScrcpyHub.bat`.

The script starts the server and opens http://localhost:3007 in your browser. If `hub/node_modules` is missing, as in a fresh copy, it runs `npm install` first. Keep the console window open while you use the hub; closing it stops the server.

To run plain scrcpy without the panel, use `scrcpy-noconsole.vbs`, or `scrcpy-console.bat` if you want to see its log.

## What it does

The sidebar has a page for each job:

| Page | Use it to |
|---|---|
| Dashboard | See battery, RAM, storage, Wi-Fi and screen details, and run quick actions such as screenshot, screen recording, lock, mute or reboot |
| Screen mirror | Start scrcpy with a chosen resolution, bitrate, frame rate and rotation, plus options like stay awake, no audio and always on top |
| Webcam | Use the phone camera as a PC webcam in Zoom, Discord or OBS, with flip and zoom |
| ADB toolbox | Set brightness and volume, install an APK by dropping it on the page, reboot into recovery or fastboot, and press hardware keys |
| Fix center | Toggle Android settings over ADB: dark mode, auto-rotate, font size, animation speed, Wi-Fi, Bluetooth, mobile data, hotspot and more |
| App manager | List user or system apps, then force stop, clear data or uninstall them |
| File manager | Browse the phone's storage, download files to the Desktop, or delete them |
| Logcat | Read the Android system log live, filtered by level or tag, and download it |
| Wireless ADB | Switch the phone to ADB over Wi-Fi on port 5555 and connect without the cable |
| ADB shell | Use an interactive shell on the phone |
| Settings | Pick the language and accent colour, and set how often the dashboard refreshes |

Screenshots and recordings are saved to your Desktop as `screenshot_<time>.png` and `recording_<time>.mp4`.

With two or more phones connected, pick one in the device list at the bottom of the sidebar. Every page acts on that phone.

## Webcam setup

The webcam page needs [ffmpeg](https://ffmpeg.org) on your `PATH`. The page shows whether it found it.

There are three ways to get the picture into a video call:

- ScrcpyHub Direct Driver registers a virtual camera with Windows. You install it from the Webcam page or Settings, and that needs Administrator rights.
- OBS Studio Bridge sends the stream into an OBS scene and starts OBS Virtual Camera. It needs OBS Studio with its WebSocket server turned on (Tools > WebSocket Server Settings).
- Web preview only shows the camera in the browser, at http://localhost:3007/api/webcam/preview.mjpg.

OBS settings live in `hub/obs-config.json`: host, port, password, scene name and the path to `obs64.exe`. Set `password` to the one shown in OBS. If the phone blocks the camera, the hub falls back to mirroring the screen and tells you to open the Camera app on the phone.

## Security

The hub can run any command on your phone, so it only listens on this PC (`127.0.0.1`), and it rejects requests from other websites. Other devices on your network cannot reach it. Don't change the listen address unless you trust everyone on that network.

## Development

The server is `hub/server.js` (Express and WebSocket). The page is plain HTML, CSS and JavaScript in `hub/public/`, with no build step.

```powershell
cd hub
npm install
npm start
npm test
```

`npm test` runs the tests in `hub/test/` with Node's built-in test runner. They cover the input checks in `safety.js` and the parsers in `parse.js`.

## Credits

[scrcpy](https://github.com/Genymobile/scrcpy) is made by Genymobile and released under the Apache License 2.0. The `adb.exe` and DLL files in this folder come from its Windows release.
