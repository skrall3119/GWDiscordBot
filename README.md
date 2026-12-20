# Warhammer Community Discord Bot

This Node.js bot checks the [Warhammer Community](https://www.warhammer-community.com/en-gb/) homepage and news archive every five minutes by default. Each new English-language article appears in Discord with a linked title, a short excerpt and a featured image when available. The bot mentions the News role when configured.

On its first run, the bot records existing articles without posting them. It remembers article IDs across restarts to avoid duplicates and queues failed deliveries for retry.
