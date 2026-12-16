# Loja da Eliane

Catálogo responsivo de produtos de beleza Natura, Avon e O Boticário, publicado em **https://lojadaeliane.com.br/** (o endereço com `www` também serve a loja; a divulgação usa o endereço sem `www`). O cliente pode pesquisar e filtrar os produtos, montar um carrinho e enviar o pedido para o WhatsApp da loja. Atendimento todos os dias, das 9h às 20h; retirada na Cidade Nova, Manaus - AM.

## Funcionalidades

- Ordem da página: banner → faixa de confiança (entrega em Manaus a partir de R$ 10, retirada grátis na Cidade Nova, Pix/dinheiro/cartão) → Catálogo → Novidades → Sobre → Contato.
- Catálogo responsivo, com busca por palavras (todas precisam bater) em nome, descrição, marca e categoria, sem acento — por exemplo, “kit natura” e “ilia” encontram os produtos. Contagem de resultados junto aos filtros e ordenação alfabética ou por preço (menor/maior); esgotados aparecem por último.
- Link direto e compartilhável de produto (`#produto=<id>`) que abre o modal do produto ao carregar, com botão “Compartilhar produto” no modal.
- Estado “Carregando produtos...” enquanto a API responde; carrinho salvo revalidado contra o estoque atual ao reabrir o site.
- SEO e compartilhamento: título e descrição com cidade/marcas, Open Graph/Twitter Card com imagem, canonical, dados estruturados da loja (JSON-LD), `robots.txt` e `sitemap.xml`.
- Cabeçalhos fixos nos modais de checkout, edição de produto e painel administrativo (título, botão de fechar e abas Pedidos/Produtos parados no topo; só o conteúdo rola).
- Seção de novidades com os quatro produtos disponíveis adicionados mais recentemente.
- Filtros combináveis por categoria (Perfumes, Colônias, KITs, Cabelo, Corpo, Maquiagem e Skincare) e marca.
- Detalhes do produto, preço, disponibilidade e quantidade em estoque.
- Carrinho salvo no navegador.
- Área administrativa para cadastrar, editar e remover produtos.
- Imagens de produtos armazenadas em uma loja pública do Vercel Blob.
- Checkout via WhatsApp com produtos, quantidades, valores, endereço e forma de pagamento (Pix, dinheiro ou cartão; parcelado em 2x ou mais tem acréscimo da maquininha, confirmado no WhatsApp).
- Entrega híbrida: programada feita pela própria loja em carro particular, com taxa fixa por faixa de distância em linha reta a partir da loja (até 5 km: R$ 10; 5–10 km: R$ 15; 10–15 km: R$ 20; 15–20 km: R$ 25; acima de 20 km ou sem distância calculável: valor a confirmar no WhatsApp), imediata via Uber pelo valor do aplicativo confirmado no WhatsApp antes do envio, ou retirada gratuita sem endereço. Em pedidos a partir de R$ 200, a programada é gratuita até 10 km e tem desconto de R$ 15 acima disso; na imediata, a loja cobre até R$ 15 do Uber e o cliente paga apenas a diferença.
- Consulta de CEP pelo ViaCEP para sugerir o endereço e estimativa de distância com geocodificação pelo Nominatim/OpenStreetMap, com alternativa de valor a confirmar quando a distância não puder ser calculada.
- Link do endereço no Google Maps e opção de incluir a localização atual, somente após autorização do cliente.
- Botão flutuante de WhatsApp com mensagem inicial preenchida, visível durante a navegação e sem cobrir carrinho ou modais.
- Página pública com informações de entrega, trocas e privacidade.

## Tecnologias e serviços

- Frontend: HTML, CSS e JavaScript sem framework.
- Hospedagem e funções de API: Vercel.
- Banco de dados do catálogo: Neon Serverless (PostgreSQL).
- Armazenamento de imagens enviadas: Vercel Blob.
- Consulta de CEP: API pública do ViaCEP.
- Geocodificação do endereço para estimar a distância de entrega: Nominatim/OpenStreetMap, sem chave de API.
- Pedidos: link do WhatsApp com mensagem preenchida.

## Estrutura do projeto

```text
api/
  _lib/adminAuth.js   Assinatura e validação das sessões administrativas
  _lib/delivery.js    Regras da entrega híbrida: faixas, desconto e distância
  _lib/orderSchema.js Esquema e migrações aditivas da tabela de pedidos
  _lib/orderValidation.js Validação dos dados, modalidade e totais do pedido
  auth/login.js       Validação de credenciais e criação da sessão
  auth/session.js     Verificação da sessão atual
  auth/logout.js      Encerramento da sessão
  catalog.js          Endpoint legado para catálogo em Blob
  orders.js           Registro e acompanhamento administrativo de pedidos
  products.js         API atual do catálogo persistido no Neon
  products/[id].js    Endpoint legado de produto individual
  upload.js           Envio de imagem ao Vercel Blob
backend/
  app.py              Backend Flask legado, não usado pela implantação Vercel
  requirements.txt    Dependências do backend Flask legado
frontend/
  index.html          Página e formulários da loja
  politicas.html      Informações públicas de entrega, trocas e privacidade
  robots.txt          Regras para buscadores
  sitemap.xml         Mapa do site para buscadores
  css/style.css       Estilos responsivos
  js/app.js           Catálogo, filtros, carrinho, checkout e administração
  js/data.js          Produtos iniciais e configurações do frontend
  images/             Fotos locais e logo da loja
frontend/assets/images/
                      Ilustrações locais dos produtos Aquavibe
package.json          Dependências Node e comando de desenvolvimento
tests/
  admin-auth*.test.js Testes de autenticação e autorização
  order-validation.test.js Validação dos dados e totais de pedidos
vercel.json           Regras de roteamento da Vercel
```

As rotas `api/catalog.js`, `api/products/[id].js` e o backend em `backend/` são compatibilidade/legado. O frontend atual usa `api/products.js`, `api/upload.js` e as rotas `api/auth/` para login, verificação e logout.

## Executar localmente

### Prévia visual estática

Para apenas abrir o site sem configurar banco de dados ou serviços:

```powershell
python -m http.server 8000 --directory .\frontend
```

Acesse `http://localhost:8000`. Nessa prévia, o catálogo usa os produtos padrão ou os dados locais do navegador. As APIs do Vercel não estarão disponíveis; portanto, alterações administrativas não serão persistidas no banco e o upload permanente de imagens não funcionará.

### Aplicação completa com as APIs

1. Instale o Node.js e o Vercel CLI. Se necessário, instale o CLI:

   ```powershell
   npm install --global vercel
   ```

2. Na raiz do projeto, instale as dependências:

   ```powershell
   npm install
   ```

3. Configure as variáveis de ambiente de desenvolvimento em `.env.local` (ou obtenha-as com `vercel env pull .env.local` após vincular o projeto):

   ```text
   DATABASE_URL=...
   BLOB_READ_WRITE_TOKEN=...
   ADMIN_USER=...
   ADMIN_PASS=...
   ADMIN_SESSION_SECRET=...
   ```

   Use os valores dos serviços Neon e Vercel do próprio projeto. Não coloque credenciais no código nem as envie ao GitHub.
   Gere `ADMIN_SESSION_SECRET` com pelo menos 32 bytes aleatórios, por exemplo:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

4. Inicie o ambiente local:

   ```powershell
   npm run dev
   ```

5. Abra a URL local apresentada pelo Vercel CLI, normalmente `http://localhost:3000`.

O arquivo `.env.local` não deve ser versionado. Arquivos `.env.*` são ignorados pelo `.gitignore` (com exceção de um eventual `.env.example`).

## Variáveis de ambiente

| Variável | Serviço/uso |
| --- | --- |
| `DATABASE_URL` | String de conexão do banco Neon usado por `/api/products`. |
| `BLOB_READ_WRITE_TOKEN` | Token de leitura e gravação criado ao conectar uma loja Vercel Blob. Necessário para o upload de imagens. |
| `ADMIN_USER` | Usuário administrativo; não há credencial padrão no código. |
| `ADMIN_PASS` | Senha administrativa forte; não há credencial padrão no código. |
| `ADMIN_SESSION_SECRET` | Segredo aleatório usado para assinar sessões administrativas. Mantenha-o privado e igual em todas as instâncias do ambiente. |

Na Vercel, configure as variáveis no projeto e nos ambientes necessários (Development, Preview e Production). Para as imagens do catálogo serem acessíveis aos clientes, a loja Blob deve permitir acesso público de leitura e estar conectada ao projeto. Depois de alterar variáveis na Vercel, faça um redeploy.

## APIs usadas pelo frontend

| Método e rota | Finalidade |
| --- | --- |
| `GET /api/products` | Lista os produtos persistidos no Neon; inicializa o catálogo padrão quando o banco ainda está vazio. |
| `POST /api/products` | Cadastra um produto; exige sessão administrativa. |
| `PUT /api/products?id=<id>` | Atualiza um produto existente; exige sessão administrativa. |
| `DELETE /api/products?id=<id>` | Remove um produto; exige sessão administrativa. |
| `POST /api/orders` | Registra um pedido a partir do checkout, valida itens e preços atuais no banco e exige consentimento do cliente. |
| `GET /api/orders` | Lista até 100 pedidos por página; aceite o cursor retornado para carregar a próxima página. Exige sessão administrativa. |
| `PATCH /api/orders?id=<id>` | Atualiza o status do pedido; exige sessão administrativa. |
| `DELETE /api/orders?id=<id>` | Exclui um pedido; exige sessão administrativa. |
| `POST /api/upload?filename=<nome>` | Recebe o arquivo binário e retorna a URL pública do Vercel Blob. Exige sessão administrativa; envie o tipo do arquivo no cabeçalho `Content-Type`. |
| `POST /api/auth/login` | Confere `ADMIN_USER` e `ADMIN_PASS` e define um cookie de sessão `HttpOnly`. |
| `GET /api/auth/session` | Verifica se o cookie de sessão ainda é válido. |
| `POST /api/auth/logout` | Encerra a sessão administrativa no navegador. |

O frontend aguarda o upload da imagem antes de salvar o produto. Se o upload falhar enquanto houver conexão, o produto não é salvo com uma imagem antiga por engano. A prévia de imagem local não substitui o armazenamento permanente.

## Fluxo do catálogo e do pedido

1. Ao abrir a loja, o frontend tenta carregar `/api/products`.
2. Se a API estiver indisponível, usa os produtos padrão e o cache local do navegador como alternativa de visualização.
3. O cliente pode filtrar por marca/categoria e pesquisar por palavras em nome, descrição, marca e categoria.
4. O carrinho fica no `localStorage` do navegador; não é compartilhado entre dispositivos.
5. No checkout, o cliente escolhe entrega programada, entrega imediata via Uber ou retirada. Nas entregas, o CEP pode preencher rua, bairro e cidade; o cliente confirma o endereço e informa o número para estimar a distância e a taxa da programada. Na retirada, o endereço não é exigido.
6. O cliente precisa autorizar o armazenamento dos dados de contato e entrega para registrar o pedido. A localização só é armazenada quando ele a solicita e concede permissão.
7. Ao finalizar, o servidor valida disponibilidade e preços atuais, registra o pedido e devolve um número. Só então o site abre o WhatsApp com esse número e os valores confirmados. Se o registro falhar, o carrinho permanece intacto para nova tentativa.
8. A consultora acompanha e atualiza os pedidos no painel administrativo. Ao receber o pedido, as unidades são reservadas por uma hora; ao confirmar, são baixadas do estoque. Cancelamentos liberam reservas e cancelamentos após confirmação devolvem as unidades.

## Administração e segurança

O acesso administrativo fica no próprio site, pelo link discreto **Área da loja** no rodapé ou pelo endereço com `#admin` no final (por exemplo, `https://lojadaeliane.com.br/#admin`); não há botão administrativo no topo da vitrine. O painel é dividido nas abas **Pedidos** (busca, filtros, atualização de status, atalho manual para WhatsApp e exclusão) e **Produtos** (resumo do estoque, cadastro, edição e remoção). A consultora carrega o histórico completo de pedidos em páginas de até 100 registros. Cada pedido oferece um atalho para abrir o WhatsApp do cliente com uma mensagem sobre o status atual já preenchida; a consultora revisa e envia manualmente, sem integração paga com a API do WhatsApp. As reservas vencem após uma hora, mas o histórico dos pedidos permanece até a remoção; pedidos recebidos vencidos precisam passar por nova validação de estoque para confirmação. Pedidos confirmados devem ser cancelados antes de excluídos, para que o estoque seja devolvido corretamente. O cliente não precisa de conta e acompanha o pedido pelo WhatsApp.

A autenticação é validada pelo servidor; operações de escrita no catálogo, upload de imagens e rotas administrativas de pedidos exigem uma sessão assinada. O cookie é `HttpOnly`, `SameSite=Strict`, tem validade de oito horas e é marcado `Secure` em produção. O endpoint público de criação de pedido valida o consentimento, os dados e os produtos/preços no banco. As rotas de leitura do catálogo permanecem públicas para os clientes.

O nome, telefone, CEP, endereço, itens, pagamento, status e horário do consentimento ficam no banco para processar o pedido. Coordenadas GPS só são armazenadas se o cliente solicitar a localização e autorizar o navegador. Os dados ficam disponíveis apenas no painel protegido e podem ser removidos manualmente pela consultora. O catálogo apresenta apenas o estoque disponível após descontar reservas ativas; quando não há unidades disponíveis, o produto aparece como esgotado.

Configure `ADMIN_USER`, `ADMIN_PASS` e `ADMIN_SESSION_SECRET` nos ambientes Development, Preview e Production da Vercel antes de usar a área administrativa. Sem essas variáveis, o login e as operações administrativas ficam indisponíveis. Como uma versão anterior do frontend continha credenciais padrão, substitua a senha administrativa por uma nova antes de ativar o painel protegido. Nunca reutilize ou publique o segredo de sessão.

## Publicação

O projeto é publicado na Vercel a partir da branch `main` do GitHub. Após enviar um commit:

1. A Vercel inicia a implantação automaticamente.
2. Em **Deployments**, aguarde a implantação de produção ficar **Ready**.
3. Se a alteração depender de uma variável de ambiente recém-configurada, faça **Redeploy** da implantação para aplicá-la.

## Observações

- Os produtos iniciais e as configurações de entrega e WhatsApp ficam em `frontend/js/data.js`; o catálogo persistente usado em produção fica no banco Neon. As regras de entrega também existem em `api/_lib/delivery.js`, onde o servidor recalcula a taxa — ao alterar faixas, limite de benefício ou coordenadas da loja, atualize os dois lados para manter tela, API e mensagem do WhatsApp consistentes.
- O CEP é consultado no ViaCEP e o endereço é geocodificado no Nominatim/OpenStreetMap apenas para estimar a distância em linha reta; se a estimativa falhar ou passar de 20 km, a entrega programada fica como valor a confirmar no WhatsApp, sem taxa automática.
- O filtro aceita as marcas Natura, Avon e O Boticário. A categoria Maquiagem fica oculta enquanto não houver produto de maquiagem cadastrado.
- A localização precisa do aparelho depende de permissão do cliente e de contexto seguro (HTTPS ou `localhost`).
- Não adicione senhas, tokens, strings de conexão ou dados pessoais de clientes aos arquivos versionados.
