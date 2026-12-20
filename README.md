# Warhammer Community Discord Bot

This Node.js bot checks the [Warhammer Community](https://www.warhammer-community.com/en-gb/) homepage and news archive every five minutes by default. It posts the title and link of each new English-language article to a Discord channel.

On its first run, the bot records existing articles without posting them. It remembers article IDs across restarts to avoid duplicates and queues failed deliveries for retry.
