# @uncensoredlabs/mcp

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Official [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server for [UncensoredLabs](https://uncensoredlabs.dev) — a prepaid, zero-retention, no-KYC OpenAI-compatible API (crypto / Monero supported) offering abliterated and standard frontier models.

## Tools

| Tool | Auth Required | Endpoint | Description |
| --- | :---: | --- | --- |
| `uncensoredlabs_list_models` | No | `GET /v1/models` | List live enabled models with context length, max output tokens, capabilities, reasoning efforts, and per-1M USD pricing. |
| `uncensoredlabs_chat` | Yes | `POST /v1/chat/completions` | Run chat completions with `prompt` or `messages`, optional `system`, `reasoning_effort`, `temperature`, and `max_tokens`. |
| `uncensoredlabs_check_credits` | Yes | `GET /v1/key` | Free read-only inspection of wallet balance, active holds, available credits, and per-key spend limits. |

## Quick Start

Run directly via `npx` (once published to npm):

```bash
UNCENSOREDLABS_API_KEY="your-api-key" npx -y @uncensoredlabs/mcp
```

Or run from source:

```bash
git clone https://github.com/xenxenxen00/uncensoredlabs-mcp.git
cd uncensoredlabs-mcp
npm install
npm run build
UNCENSOREDLABS_API_KEY="your-api-key" node dist/cli.js
```

## Client Configuration

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "uncensoredlabs": {
      "command": "npx",
      "args": ["-y", "@uncensoredlabs/mcp"],
      "env": {
        "UNCENSOREDLABS_API_KEY": "your-api-key"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add uncensoredlabs -e UNCENSOREDLABS_API_KEY="your-api-key" -- npx -y @uncensoredlabs/mcp
```

### Cursor

Add to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "uncensoredlabs": {
      "command": "npx",
      "args": ["-y", "@uncensoredlabs/mcp"],
      "env": {
        "UNCENSOREDLABS_API_KEY": "your-api-key"
      }
    }
  }
}
```

### Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "uncensoredlabs": {
      "command": "npx",
      "args": ["-y", "@uncensoredlabs/mcp"],
      "env": {
        "UNCENSOREDLABS_API_KEY": "your-api-key"
      }
    }
  }
}
```

### Docker

```bash
docker build -t uncensoredlabs-mcp .
docker run --rm -i -e UNCENSOREDLABS_API_KEY="your-api-key" uncensoredlabs-mcp
```

## Environment Variables

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `UNCENSOREDLABS_API_KEY` | For chat & credits | — | API key from [uncensoredlabs.dev](https://uncensoredlabs.dev). Not needed for `uncensoredlabs_list_models`. |
| `UNCENSOREDLABS_BASE_URL` | No | `https://uncensoredlabs.dev/v1` | Override the API base URL. |

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

## License

MIT — see [LICENSE](LICENSE).
