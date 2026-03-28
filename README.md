# pi-autocontinue

`AutoContinue` is a pi extension that keeps a session moving by sending a follow-up message after each completed agent reply.

## Features

- `/autocontinue [reply]` enables the loop, default reply is `continue`
- `/autocontinue-stop` stops the loop entirely
- `/autocontinue-status` shows the current state
- Footer status shows `AutoContinue:on`, `AutoContinue:off`, or a live countdown like `AutoContinue:7s`
- Any keypress during the countdown cancels that one countdown so you can start typing immediately
- `Esc` during the countdown cancels it and turns `AutoContinue` off
- State is persisted in the current session branch

## Install

From GitHub:

```bash
pi install git:github.com/trotsky1997/pi-autocontinue
```

Pin a tagged version:

```bash
pi install git:github.com/trotsky1997/pi-autocontinue@v0.1.0
```

Project-local install:

```bash
pi install -l git:github.com/trotsky1997/pi-autocontinue
```

## Commands

- `/autocontinue [reply]`
- `/autocontinue-stop`
- `/autocontinue-status`

## Behavior

- After each completed agent reply, the extension starts a 10 second countdown.
- The countdown hint explains that any key interrupts the current countdown and `Esc` turns the feature off.
- Pressing any key during the countdown cancels only that countdown and lets the key continue through to the editor or its normal shortcut.
- Pressing `Esc` during the countdown cancels it, turns `AutoContinue` off, and consumes the key so pi's default `Escape` handling does not also fire.
- If the user does not interrupt, the extension sends the configured reply as a user message.

## Development

Run it directly while developing:

```bash
pi -e ./index.ts
```
