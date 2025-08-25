# Discord Bot + Efí Pix (Starter Kit)

Este projeto é um ponto de partida simples para um bot de vendas no Discord que:
- Gera cobranças Pix via Efí (API Pix)
- Recebe confirmações por webhook (Express)
- Entrega cargos (roles) e itens digitais automaticamente
- Armazena pedidos em SQLite

## Passos rápidos

1) Copie `.env.example` para `.env` e preencha com seus dados do Discord e Efí.
2) Instale dependências: `npm install`
3) Registre comandos: `npm run register:commands`
4) Rode localmente: `npm run dev`
5) A URL do webhook local será `http://localhost:3000/efi/webhook` (use um túnel ou hospede no Render/Railway para que a Efí consiga chamar).
6) Use **/comprar** no Discord e siga as instruções por DM.

## Observações
- Para vender cargos, ajuste o `roleId` no `src/catalog.json`.
- O bot precisa da permissão **Manage Roles** e o cargo do bot deve estar **acima** do cargo a ser entregue na hierarquia.
- Verifique no painel da Efí a criação das credenciais Pix, certificado PFX e o cadastro do webhook para sua **chave Pix**.