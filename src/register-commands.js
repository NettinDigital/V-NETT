import "dotenv/config";
import { REST, Routes, SlashCommandBuilder } from "discord.js";

const { DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID } = process.env;

const commands = [
  new SlashCommandBuilder().setName("ajuda").setDescription("Mostra os comandos disponíveis"),
  new SlashCommandBuilder().setName("comprar").setDescription("Listar produtos e criar cobrança Pix"),
  new SlashCommandBuilder().setName("meuspedidos").setDescription("Lista seus últimos pedidos"),
].map(c => c.toJSON());

const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

async function main() {
  try {
    if (!DISCORD_GUILD_ID) {
      console.log("Registrando comandos GLOBAIS...");
      const data = await rest.put(Routes.applicationCommands(DISCORD_CLIENT_ID), { body: commands });
      console.log(`Foram registrados ${data.length} comandos globais.`);
    } else {
      console.log("Registrando comandos no GUILD (mais rápido para testes)...");
      const data = await rest.put(Routes.applicationGuildCommands(DISCORD_CLIENT_ID, DISCORD_GUILD_ID), { body: commands });
      console.log(`Foram registrados ${data.length} comandos em ${DISCORD_GUILD_ID}.`);
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

main();