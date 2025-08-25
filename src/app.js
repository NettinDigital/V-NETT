import "dotenv/config";
import express from "express";
import { Client, GatewayIntentBits, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { initDB, createOrder, listOrdersByUser, markPaidByTxid, getOrderByTxid, markDelivered } from "./db.js";
import { createCharge } from "./efi.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const {
  DISCORD_TOKEN,
  DISCORD_GUILD_ID,
  PUBLIC_BASE_URL,
  WEBHOOK_SECRET,
  PORT
} = process.env;

if (!DISCORD_TOKEN) {
  console.error("ERRO: DISCORD_TOKEN não encontrado (.env).");
  process.exit(1);
}

const catalogPath = path.join(__dirname, "catalog.json");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf-8"));

initDB();

// === Discord Client ===
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers // necessário para atribuir cargos de forma confiável
  ]
});

client.once("ready", () => {
  console.log(`Bot logado como ${client.user.tag}`);
});

function formatCurrency(n) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
}

function buildCatalogEmbed() {
  const embed = new EmbedBuilder()
    .setTitle("🛒 Loja da Comunidade")
    .setDescription("Use **/comprar** novamente e informe o ID do item quando solicitado.")
    .setFooter({ text: "Pagamentos via Pix (Efí). Segurança e entrega automática." });

  catalog.forEach(item => {
    embed.addFields({
      name: `${item.name} — ${formatCurrency(item.price)}`,
      value: `ID: \`${item.id}\` • ${item.description || "Sem descrição"}`
    });
  });
  return embed;
}

// === Web Server (Express) para Webhook Efí ===
const app = express();
app.use(express.json());

// Webhook Efí: POST /efi/webhook
app.post("/efi/webhook", async (req, res) => {
  // Verificação simples de "segredo"
  const auth = req.headers["x-webhook-secret"];
  if (WEBHOOK_SECRET && auth !== WEBHOOK_SECRET) {
    return res.status(401).json({ ok: false });
  }

  try {
    // O corpo típico enviado por provedores Pix contém { pix: [ { endToEndId, txid, valor, ... } ] }
    const body = req.body;
    if (body && Array.isArray(body.pix)) {
      for (const p of body.pix) {
        const txid = p.txid;
        const e2eid = p.endToEndId;
        if (!txid) continue;
        await markPaidByTxid({ txid, e2eid });

        // Buscar pedido para entregar
        const order = await getOrderByTxid(txid);
        if (!order) continue;

        // Entregar
        const guild = await client.guilds.fetch(order.guild_id);
        const member = await guild.members.fetch(order.user_id).catch(() => null);

        const item = catalog.find(i => i.id === order.item_id);
        if (item && member) {
          if (item.type === "ROLE") {
            // O bot precisa permissão MANAGE_ROLES e o cargo do bot acima do cargo a ser entregue.
            const role = guild.roles.cache.get(item.roleId);
            if (role) {
              await member.roles.add(role).catch(() => {});
            }
          } else if (item.type === "DIGITAL") {
            await member.send(item.deliveryText || "Seu item digital foi liberado.").catch(() => {});
          }
          await markDelivered(order.id);
        }
      }
    }
    res.json({ received: true });
  } catch (err) {
    console.error("Erro no webhook:", err);
    res.status(500).json({ error: true });
  }
});

app.get("/", (_req, res) => {
  res.send("OK: bot e webhook rodando.");
});

// Inicia servidor HTTP
const port = Number(PORT) || 3000;
app.listen(port, () => {
  console.log(`HTTP ouvindo em http://localhost:${port}`);
  if (PUBLIC_BASE_URL) {
    console.log(`Webhook público esperado em: ${PUBLIC_BASE_URL}/efi/webhook`);
  }
});

// === Handlers de comandos ===
client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ajuda") {
    const help = new EmbedBuilder()
      .setTitle("🤖 Comandos do Bot")
      .setDescription([
        "**/comprar** — lista produtos e cria cobrança Pix",
        "**/meuspedidos** — seus últimos pedidos e status",
        "**/ajuda** — esta ajuda"
      ].join("\n"));
    await interaction.reply({ embeds: [help], ephemeral: true });
  }

  if (interaction.commandName === "meuspedidos") {
    const rows = await listOrdersByUser(interaction.user.id);
    if (!rows.length) {
      return interaction.reply({ content: "Você ainda não fez pedidos.", ephemeral: true });
    }
    const lines = rows.map(r => `#${r.id} • ${r.item_name} • ${formatCurrency(r.amount)} • ${r.status}`);
    await interaction.reply({ content: lines.join("\n"), ephemeral: true });
  }

  if (interaction.commandName === "comprar") {
    // Passo 1: listar catálogo e pedir ID via modal simples (para leigos: faremos por prompt ephemeral)
    const embed = buildCatalogEmbed();
    await interaction.reply({ embeds: [embed], ephemeral: true });

    // Hack simples: ouvir próxima mensagem do usuário com o ID do item (em produção, use Modals/Components)
    const filter = m => m.author.id === interaction.user.id;
    await interaction.followUp({ content: "Responda com o **ID do item** que deseja comprar.", ephemeral: true });

    const channel = await interaction.user.createDM().catch(() => null);
    if (!channel) {
      return interaction.followUp({ content: "Abra sua DM comigo e me diga o ID do item.", ephemeral: true });
    }
    await channel.send("Qual **ID do item** você quer comprar? (ex: cargo_vip)");

    const collected = await channel.awaitMessages({ max: 1, time: 60_000, filter: (m) => m.author.id === interaction.user.id }).catch(() => null);
    if (!collected || collected.size === 0) {
      return interaction.followUp({ content: "Tempo esgotado. Rode /comprar novamente quando quiser.", ephemeral: true });
    }
    const answer = collected.first().content.trim();
    const item = catalog.find(i => i.id === answer);
    if (!item) {
      return channel.send("ID inválido. Rode /comprar de novo.");
    }

    // Passo 2: criar pedido local
    const txid = crypto.randomBytes(10).toString("hex"); // máx ~35 chars no Pix
    const { id: orderId } = await createOrder({
      guildId: interaction.guildId,
      userId: interaction.user.id,
      itemId: item.id,
      itemName: item.name,
      amount: item.price,
      status: "PENDING",
      txid
    });

    // Passo 3: criar cobrança Pix (Efí)
    await channel.send("Gerando cobrança Pix...");
    try {
      const { charge, qrcode } = await createCharge({
        amount: item.price,
        description: `Pedido #${orderId} - ${item.name}`,
        txid
      });

      const copiaCola = (qrcode && (qrcode.qrcode || qrcode.qrCode || qrcode.copiaECola)) || "COPIA_E_COLA_NAO_DISPONIVEL";
      const base64Img = (qrcode && (qrcode.imagemQrcode || qrcode.imagem)) || null;

      await channel.send([
        `**Pedido #${orderId}**`,
        `Item: ${item.name}`,
        `Valor: ${formatCurrency(item.price)}`,
        ``,
        `Pague via Pix usando o **copia e cola** abaixo:`
      ].join("\n"));
      await channel.send("```" + copiaCola + "```");

      if (base64Img && base64Img.startsWith("data:image")) {
        // salvar temporário para enviar como anexo
        const imgPath = path.join(__dirname, `qrcode_${orderId}.png`);
        // base64Img: "data:image/png;base64,<...>"
        const b64 = base64Img.split(",")[1];
        fs.writeFileSync(imgPath, Buffer.from(b64, "base64"));
        await channel.send({ files: [imgPath] }).catch(() => {});
        fs.unlink(imgPath, () => {});
      }

      await channel.send(`Após pagar, aguarde a confirmação (webhook). Se preferir, verifique com **/meuspedidos**.`);
      if (process.env.PUBLIC_BASE_URL) {
        await channel.send(`Caso precise configurar o webhook da Efí, use esta URL: **${process.env.PUBLIC_BASE_URL}/efi/webhook**`);
      }
    } catch (err) {
      console.error(err);
      await channel.send("Erro ao gerar a cobrança Pix. Verifique as credenciais da Efí e tente novamente.");
    }
  }
});

client.login(DISCORD_TOKEN);