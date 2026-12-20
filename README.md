# Warhammer Community Discord bot

Checks the [homepage](https://www.warhammer-community.com/en-gb/) Latest News and Latest Features sections alongside [All News and Features](https://www.warhammer-community.com/en-gb/all-news-and-features/) every five minutes. Each new English article gets one Discord message with a bold title and a link. The bot uses Discord's REST API and doesn't read chat messages.

## Setup

1. Install [Node.js](https://nodejs.org/) 24 LTS if needed. No packages are required. Open PowerShell in this folder and run `node bot.js --preview` to check the news source without sending anything.
2. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). On the Bot page, generate a token for this new bot. Keep it private. No privileged intents are needed.
3. Under Installation, enable Guild Install, select Discord Provided Link and include the `bot` scope with View Channels, Send Messages and Embed Links. Use the install link to add the bot to your server. Check that the target text channel allows those permissions. See [Discord's setup guide](https://docs.discord.com/developers/quick-start/getting-started).
4. In Discord, enable Developer Mode under User Settings → Advanced. Right-click the text channel and choose Copy Channel ID.
5. Open `.env` in this folder. If missing, copy `.env.example` to `.env`. Paste the bot token after `DISCORD_BOT_TOKEN=` without a Bot prefix, and the channel ID after `DISCORD_CHANNEL_ID=`. Save the file. Keep it out of source control.
6. Start the bot from this folder with `node --env-file=.env bot.js`. Leave the process running on an awake, connected machine. Stop with Ctrl+C. Restart after changing settings.

## Operation

The first successful check records the current articles silently. Subsequent checks post unseen articles oldest first. The first Discord send is when a new article appears, so the initialization log alone doesn't verify permissions. The bot may appear offline because it doesn't connect to the Discord Gateway.

Keep one process running per channel and preserve `state-<channel ID>.json` across restarts. It stores article IDs and queued posts. Failed sends retry on subsequent successful checks. Discord rate limits are handled separately. A crash just after a send can still result in a duplicate.

The bot merges the homepage sections and first archive page by ID and sorts by publication day. Articles from before the initial UTC date are skipped. Upgrading from the archive-only version records the combined list silently once. Long outages can miss articles that leave both pages. Site caching can delay announcements. If the site changes its page format, check the logged error and run the preview again. Set `POLL_MINUTES` to a whole number from 1 to 1440 to change the interval.

Run `node --test` for offline tests.
