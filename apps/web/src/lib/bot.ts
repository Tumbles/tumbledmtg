/** The AI opponent: its avatar is public/tumblebot.png, shown wherever a player with no account is named like the bot. */
export const BOT_AVATAR = "/tumblebot.png";
export const isBotName = (name: string) => /^TumbleBot( \d+)?$/.test(name) || name === "Forge AI";
