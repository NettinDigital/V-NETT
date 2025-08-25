import axios from "axios";
import https from "https";
import fs from "fs";

const {
  EFI_BASE_URL,
  EFI_CLIENT_ID,
  EFI_CLIENT_SECRET,
  EFI_CERT_PATH,
  EFI_CERT_PASS,
  EFI_PIX_KEY,
} = process.env;

function makeHttp() {
  const agent = new https.Agent({
    pfx: fs.readFileSync(EFI_CERT_PATH),
    passphrase: EFI_CERT_PASS
  });
  return axios.create({
    baseURL: EFI_BASE_URL,
    httpsAgent: agent,
    headers: {
      "Content-Type": "application/json"
    },
    timeout: 10000
  });
}

let cachedToken = null;
let tokenExpiresAt = 0;

export async function getAccessToken() {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt - 60_000) {
    return cachedToken;
  }
  const http = makeHttp();
  const body = {
    grant_type: "client_credentials"
  };
  const auth = {
    username: EFI_CLIENT_ID,
    password: EFI_CLIENT_SECRET
  };
  const { data } = await http.post("/oauth/token", body, { auth });
  cachedToken = data.access_token;
  tokenExpiresAt = now + (data.expires_in * 1000);
  return cachedToken;
}

// Cria cobrança imediata (cob) com TXID customizado
export async function createCharge({ amount, description, txid }) {
  const token = await getAccessToken();
  const http = makeHttp();
  const body = {
    caledario: { expiracao: 3600 }, // alguns provedores usam "calendario"
    calendario: { expiracao: 3600 },
    valor: { original: Number(amount).toFixed(2) },
    chave: EFI_PIX_KEY,
    solicitacaoPagador: description,
    txid
  };
  const { data } = await http.post("/v2/cob", body, {
    headers: { Authorization: `Bearer ${token}` }
  });
  // Recupera o QRCode via loc.id
  const locId = data.loc && data.loc.id;
  let qr = null;
  if (locId) {
    const qrRes = await http.get(`/v2/loc/${locId}/qrcode`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    qr = qrRes.data;
  }
  return { charge: data, qrcode: qr };
}