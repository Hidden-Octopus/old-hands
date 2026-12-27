# Security

Old Hands can see your screen and use your mouse and keyboard, so please report anything that gets around its safety rules: a send, delete or payment without the card, typing into a password box, a password manager showing in a picture, or an Esc twice that doesn't stop it.

Report it privately with **Security → Report a vulnerability** on this repository. Please don't post a working trick in a public issue first.

This is an early version, looked after in spare time. Only the newest version gets fixes.

## What it does not protect against

- **Other programs on your Mac.** A program already running as you could start the helper itself and use the screen and mouse permissions you gave it, without the gate. If you stop using Old Hands, remove it from Screen Recording and Accessibility.
- **What else your assistant can do.** An assistant that can run commands doesn't need Old Hands to change your Mac, and could edit the settings file.
- **A spoken yes, if you turn it on.** The two words on the card are left out of Old Hands' own pictures, but not out of pictures taken by other programs. If your assistant has another way to see your screen, leave `voiceYes` off.
- **Names it doesn't know.** The gate matches words. A button called "Go" that sends something is an ordinary click to it.
- **What is in the picture.** Only the windows of password managers and your `blockedApps` are left out. Everything else you can see, the assistant can see.
