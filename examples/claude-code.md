# Using Old Hands with Claude

`npm run setup` prints these lines with your own paths filled in.

## Claude Code (terminal or the Claude app's Code tab)

```sh
claude mcp add old-hands -- node /full/path/to/old-hands/src/server.mjs
```

Start a session and say something like: "Use old-hands to look at my screen and tell me what's open." It starts in practice mode, so it will point but not click.

To talk instead of type, use the voice conversation in the Claude app's Code tab ("Talk to Claude"), where your plan includes it. Then you can ask "what are you doing now?" at any time, and press Esc twice to stop.

To remove it: `claude mcp remove old-hands`

## Claude Desktop (chat)

Open Settings → Developer → Edit Config, and add. Use the full path to `node` (`which node` shows it), because the app may not find it otherwise:

```json
{
  "mcpServers": {
    "old-hands": {
      "command": "/usr/local/bin/node",
      "args": ["/full/path/to/old-hands/src/server.mjs"]
    }
  }
}
```

Quit Claude Desktop all the way (Cmd+Q) and open it again.

## Any other MCP app

Run `node src/server.mjs` as a stdio MCP server. To try it without a Mac or any permissions, add `--fake`: it pretends to be a screen and never touches anything.

## A first session to try

1. "Look at my screen. What's open?"
2. "Point at the search box in Safari." (Practice mode shows where.)
3. In the menu bar hand icon, click **Practice mode** so the check mark goes away.
4. "Search the web for tomorrow's weather."
5. "Draft a reply to the top email, but don't send it." When it reaches Send, a card appears. Click "Don't" to see it stop.
