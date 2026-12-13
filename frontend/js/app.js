// Estado da aplicação
let products = [];
let cart = [];
let currentCategory = 'all';
let currentBrand = 'all';
let currentSlide = 0;
let sliderInterval = null;
let sliderResumeTimeout = null;
let sliderIsHovered = false;
let sliderHasFocus = false;
let sliderPointerDown = false;
let editingProductId = null;
let checkoutCoordinates = null;
let checkoutRequestId = null;
let checkoutSubmitting = false;
let checkoutCepAutofilledAddress = '';
let checkoutCepRequestId = 0;
let lastCheckoutCepLookup = '';
let imageUploadPromise = Promise.resolve();
let imageUploadFailed = false;
let imageUploadVersion = 0;
let adminOrders = [];
let adminOrdersCursor = null;
let adminOrdersHasMore = false;
let adminOrdersLoading = false;
const legacySeedProductIds = new Set(['1', '2', '3', '4', '5', '6', '7', '8']);

// Inicialização
document.addEventListener('DOMContentLoaded', async () => {
  await initProducts();
  initCart();
  renderProducts();
  renderNewArrivals();
  initSlider();
  initHeader();
  initScrollNavigation();
});

// Produtos
async function initProducts() {
  try {
    const res = await fetch('/api/products');
    const data = await res.json();
    if (res.ok && data?.ok && Array.isArray(data.items)) {
      products = data.items;
      saveProducts();
      return;
    }
  } catch {}
  const stored = localStorage.getItem('natura_products');
  if (!stored) {
    products = [...defaultProducts];
  } else {
    const storedProducts = JSON.parse(stored);
    const defaultProductIds = new Set(defaultProducts.map(product => product.id));
    const customProducts = storedProducts.filter(product =>
      !legacySeedProductIds.has(product.id) && !defaultProductIds.has(product.id)
    );
    products = [
      ...defaultProducts.map(product => storedProducts.find(item => item.id === product.id) || product),
      ...customProducts,
    ];
  }
  saveProducts();
}

function saveProducts() {
  localStorage.setItem('natura_products', JSON.stringify(products));
}

function getFilteredProducts() {
  const search = normalizeSearchText(document.getElementById('searchInput')?.value);
  return products.filter(p => {
    const matchesCategory = currentCategory === 'all' || p.category === currentCategory;
    const matchesBrand = currentBrand === 'all' || p.brand?.toLowerCase() === currentBrand.toLowerCase();
    const matchesSearch = normalizeSearchText(p.name).includes(search)
      || normalizeSearchText(p.description).includes(search);
    return matchesCategory && matchesBrand && matchesSearch;
  });
}

function sortProductsAlphabetically(items) {
  return [...items].sort(compareProductsByName);
}

function compareProductsByName(a, b) {
  return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
}

function sortCatalogProducts(items) {
  const sortOrder = document.getElementById('sortFilter')?.value || 'name';
  const sortedItems = [...items];
  if (sortOrder === 'price-asc') {
    return sortedItems.sort((a, b) => a.price - b.price || compareProductsByName(a, b));
  }
  if (sortOrder === 'price-desc') {
    return sortedItems.sort((a, b) => b.price - a.price || compareProductsByName(a, b));
  }
  return sortedItems.sort(compareProductsByName);
}

function renderProducts() {
  const grid = document.getElementById('productsGrid');
  if (!grid) return;

  updateCategoryControls();
  updateHomepageBrandHighlight();
  const filtered = sortCatalogProducts(getFilteredProducts());
  
  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="cart-empty" style="grid-column: 1/-1;">
        <div class="cart-empty-icon">📦</div>
        <h4>Nenhum produto encontrado</h4>
        <p>Experimente outra busca ou limpe os filtros para ver os produtos disponíveis.</p>
        <button type="button" class="btn-secondary" onclick="clearCatalogFilters()">Limpar filtros</button>
      </div>
    `;
    return;
  }
  
  grid.innerHTML = renderProductCards(filtered);
}

function renderNewArrivals() {
  const section = document.getElementById('newArrivals');
  const grid = document.getElementById('newArrivalsGrid');
  if (!section || !grid) return;

  const latestProducts = products
    .filter(product => {
      const createdAt = Number(product.createdAt);
      return product.isAvailable && product.stock > 0 && Number.isFinite(createdAt) && createdAt > 0;
    })
    .sort((a, b) => Number(b.createdAt) - Number(a.createdAt) || compareProductsByName(a, b))
    .slice(0, 4);

  section.hidden = latestProducts.length === 0;
  grid.innerHTML = renderProductCards(latestProducts);
}

function renderProductCards(items) {
  return items.map(product => `
    <div class="product-card" onclick="openProductModal('${product.id}')">
      <div class="product-image">
        <img src="${product.image}" alt="${product.name}" loading="lazy">
        <span class="product-badge">${product.brand}</span>
        ${getStockBadge(product)}
      </div>
      <div class="product-info">
        <h3>${product.name}</h3>
        <div class="product-footer">
          <span class="product-price">${formatPrice(product.price)}</span>
          <button class="btn-add" onclick="event.stopPropagation(); addToCart('${product.id}')" 
            ${!product.isAvailable || product.stock === 0 ? 'disabled' : ''}>
            +
          </button>
        </div>
      </div>
    </div>
  `).join('');
}

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
}

function updateCategoryControls() {
  const hasMakeupProducts = products.some(product => product.category === 'maquiagem');
  const makeupOption = document.getElementById('makeupCategoryOption');
  if (makeupOption) makeupOption.hidden = !hasMakeupProducts;

  document.querySelectorAll('[data-footer-category="maquiagem"]').forEach(link => {
    link.hidden = !hasMakeupProducts;
  });

  if (!hasMakeupProducts && currentCategory === 'maquiagem') {
    currentCategory = 'all';
  }

  const categoryFilter = document.getElementById('categoryFilter');
  if (categoryFilter) categoryFilter.value = currentCategory;
  updateActiveCategoryFilter();
}

function updateActiveCategoryFilter() {
  const activeFilter = document.getElementById('activeCategoryFilter');
  const label = document.getElementById('activeCategoryFilterLabel');
  if (!activeFilter || !label) return;

  activeFilter.hidden = currentCategory === 'all';
  label.textContent = currentCategory === 'all'
    ? ''
    : `Categoria ativa: ${categories[currentCategory] || currentCategory}`;
}

function updateHomepageBrandHighlight() {
  const boticarioCount = products.filter(product =>
    normalizeSearchText(product.brand) === normalizeSearchText('O Boticário')
  ).length;
  const reducedHighlight = boticarioCount <= 1;
  const heroDescription = document.getElementById('heroBrandDescription');
  const aboutImage = document.getElementById('aboutConsultantImage');
  const aboutDescription = document.getElementById('aboutConsultantDescription');

  if (heroDescription) {
    heroDescription.textContent = reducedHighlight
      ? 'Descubra sua essência com produtos Natura e Avon'
      : 'Descubra a sua essência com produtos Natura, Avon e O Boticário';
  }
  if (aboutImage) {
    aboutImage.alt = reducedHighlight
      ? 'Eliane Santos, consultora Natura e Avon'
      : 'Eliane Santos, consultora Natura, Avon e O Boticário';
  }
  if (aboutDescription) {
    aboutDescription.textContent = reducedHighlight
      ? 'Consultora Natura e Avon'
      : 'Consultora Natura, Avon e O Boticário';
  }
}

function getStockBadge(product) {
  if (!product.isAvailable || product.stock === 0) {
    return `<div class="product-stock out"><span>Esgotado</span></div>`;
  }
  if (product.stock <= 5) {
    return `<span class="product-stock low">Últimas ${product.stock} un.</span>`;
  }
  return '';
}

function setCategory(category) {
  const hasMakeupProducts = products.some(product => product.category === 'maquiagem');
  currentCategory = category === 'maquiagem' && !hasMakeupProducts ? 'all' : category;
  const categoryFilter = document.getElementById('categoryFilter');
  if (categoryFilter) categoryFilter.value = currentCategory;
  updateActiveCategoryFilter();
  renderProducts();
}

function navigateToCategory(category) {
  const searchInput = document.getElementById('searchInput');
  const brandFilter = document.getElementById('brandFilter');
  if (searchInput) searchInput.value = '';
  currentBrand = 'all';
  if (brandFilter) brandFilter.value = 'all';
  setCategory(category);
  document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' });
}

function clearCatalogFilters() {
  const searchInput = document.getElementById('searchInput');
  const brandFilter = document.getElementById('brandFilter');
  if (searchInput) searchInput.value = '';
  currentBrand = 'all';
  if (brandFilter) brandFilter.value = 'all';
  setCategory('all');
}

function setBrand(brand) {
  currentBrand = brand;
  renderProducts();
}

function filterProducts() {
  renderProducts();
}

// Modal de Produto
function openProductModal(productId) {
  const product = products.find(p => p.id === productId);
  if (!product) return;

  const cartItem = cart.find(item => item.product.id === productId);
  const alreadyInCart = cartItem?.quantity || 0;
  modalMaxQuantity = Math.max(0, Number(product.stock) - alreadyInCart);
  modalQuantity = modalMaxQuantity > 0 ? 1 : 0;
  
  const modal = document.getElementById('productModal');
  const body = document.getElementById('modalBody');
  
  body.innerHTML = `
    <div class="product-modal-content">
      <div class="product-modal-image">
        <img src="${product.image}" alt="${product.name}">
      </div>
      <div class="product-modal-info">
        <span class="brand">${product.brand}</span>
        <h2>${product.name}</h2>
        ${formatProductDescription(product.description)}
        <div class="price-stock">
          <span class="price">${formatPrice(product.price)}</span>
          <span class="stock ${getStockClass(product)}">${getStockText(product)}</span>
        </div>
        <div class="quantity-selector">
          <label>Quantidade:</label>
          <div class="quantity-control">
            <button id="modalQuantityMinus" onclick="updateModalQuantity(-1)" ${modalQuantity <= 1 ? 'disabled' : ''}>-</button>
            <span id="modalQuantity">${modalQuantity}</span>
            <button id="modalQuantityPlus" onclick="updateModalQuantity(1)" ${modalQuantity >= modalMaxQuantity ? 'disabled' : ''}>+</button>
          </div>
        </div>
        <p class="quantity-limit" id="modalQuantityLimit" aria-live="polite">
          ${modalMaxQuantity > 0
    ? `${alreadyInCart ? `Você já tem ${alreadyInCart} no carrinho. ` : ''}Estoque disponível para adicionar: ${modalMaxQuantity} ${modalMaxQuantity === 1 ? 'unidade' : 'unidades'}.`
    : 'O limite de estoque deste produto já está no carrinho.'}
        </p>
        <button class="btn-primary" onclick="addModalToCart('${product.id}')" 
          ${!product.isAvailable || modalMaxQuantity === 0 ? 'disabled' : ''}>
          🛍 Adicionar ao Carrinho
        </button>
      </div>
    </div>
  `;
  
  modal.classList.add('active');
}

function formatProductDescription(description) {
  const paragraphs = String(description ?? '')
    .split(/\s*[•●]\s*|\r?\n+/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);

  if (paragraphs.length <= 1) {
    return `<p class="description">${escapeHtml(paragraphs[0] || '')}</p>`;
  }

  return `<ul class="description">${paragraphs
    .map(paragraph => `<li>${escapeHtml(paragraph)}</li>`)
    .join('')}</ul>`;
}

function closeProductModal() {
  document.getElementById('productModal').classList.remove('active');
}

let modalQuantity = 1;
let modalMaxQuantity = 0;

function updateModalQuantity(delta) {
  const nextQuantity = modalQuantity + delta;
  if (nextQuantity < 1 || nextQuantity > modalMaxQuantity) {
    const limit = document.getElementById('modalQuantityLimit');
    if (limit) {
      limit.textContent = `Limite de estoque atingido: você pode adicionar até ${modalMaxQuantity} ${modalMaxQuantity === 1 ? 'unidade' : 'unidades'}.`;
    }
    return;
  }
  modalQuantity = nextQuantity;
  document.getElementById('modalQuantity').textContent = modalQuantity;
  document.getElementById('modalQuantityMinus').disabled = modalQuantity <= 1;
  document.getElementById('modalQuantityPlus').disabled = modalQuantity >= modalMaxQuantity;
}

function addModalToCart(productId) {
  if (modalQuantity < 1 || modalQuantity > modalMaxQuantity) {
    showNotification('A quantidade solicitada ultrapassa o estoque disponível.', 'warning');
    return;
  }
  if (!addToCart(productId, modalQuantity)) return;
  closeProductModal();
  modalQuantity = 1;
}

function getStockClass(product) {
  if (!product.isAvailable || product.stock === 0) return 'out';
  if (product.stock <= 5) return 'low';
  return 'in';
}

function getStockText(product) {
  if (!product.isAvailable || product.stock === 0) return 'Esgotado';
  if (product.stock <= 5) {
    return product.stock === 1
      ? 'Apenas 1 unidade'
      : `Apenas ${product.stock} unidades`;
  }
  return 'Em estoque';
}

// Carrinho
function initCart() {
  const stored = localStorage.getItem('natura_cart');
  if (stored) {
    const productById = new Map(products.map(product => [product.id, product]));
    cart = JSON.parse(stored)
      .filter(item => productById.has(item.product?.id))
      .map(item => ({ ...item, product: productById.get(item.product.id) }))
      .filter(item => item.quantity > 0);
  }
  saveCart();
}

function saveCart() {
  localStorage.setItem('natura_cart', JSON.stringify(cart));
  updateCartUI();
}

function addToCart(productId, quantity = 1) {
  const product = products.find(p => p.id === productId);
  if (!product || !product.isAvailable || Number(product.stock) <= 0) return false;
  
  const existing = cart.find(item => item.product.id === productId);

  const requestedQuantity = Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0
    ? Number(quantity)
    : 1;
  const availableToAdd = Math.max(0, Number(product.stock) - (existing?.quantity || 0));
  if (availableToAdd === 0) {
    showNotification('O limite de estoque deste produto já está no carrinho.', 'warning');
    return false;
  }

  const quantityToAdd = Math.min(requestedQuantity, availableToAdd);
  if (existing) existing.quantity += quantityToAdd;
  else cart.push({ product, quantity: quantityToAdd });
  
  saveCart();
  showNotification(quantityToAdd < requestedQuantity
    ? `Estoque limitado: adicionamos ${quantityToAdd} ${quantityToAdd === 1 ? 'unidade' : 'unidades'} disponíveis.`
    : 'Produto adicionado ao carrinho!',
  quantityToAdd < requestedQuantity ? 'warning' : 'success');
  return true;
}

function removeFromCart(productId) {
  cart = cart.filter(item => item.product.id !== productId);
  saveCart();
  renderCartItems();
}

function updateCartQuantity(productId, delta) {
  const item = cart.find(item => item.product.id === productId);
  if (!item) return;
  
  const newQuantity = item.quantity + delta;
  
  if (newQuantity <= 0) {
    removeFromCart(productId);
    return;
  }
  
  if (newQuantity > item.product.stock) {
    showNotification('Quantidade máxima em estoque atingida!', 'warning');
    return;
  }
  
  item.quantity = newQuantity;
  saveCart();
  renderCartItems();
}

function updateCartUI() {
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  document.getElementById('cartCount').textContent = count;
  const checkoutButton = document.getElementById('cartCheckoutButton');
  if (checkoutButton) checkoutButton.disabled = cart.length === 0;
  updateCartTotals();
}

function toggleCart() {
  const drawer = document.getElementById('cartDrawer');
  const overlay = document.getElementById('cartOverlay');
  
  drawer.classList.toggle('active');
  overlay.classList.toggle('active');
  
  if (drawer.classList.contains('active')) {
    renderCartItems();
  }
}

function renderCartItems() {
  const container = document.getElementById('cartItems');
  
  if (cart.length === 0) {
    container.innerHTML = `
      <div class="cart-empty">
        <div class="cart-empty-icon">🛍</div>
        <h4>Carrinho vazio</h4>
        <p>Adicione produtos para começar sua compra</p>
        <button class="btn-primary" onclick="toggleCart()">Continuar Comprando</button>
      </div>
    `;
    updateCartTotals();
    return;
  }
  
  container.innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-image">
        <img src="${item.product.image}" alt="${item.product.name}">
      </div>
      <div class="cart-item-info">
        <h4>${item.product.name}</h4>
        <span class="price">${formatPrice(item.product.price)}</span>
        <div class="cart-item-actions">
          <div class="quantity-control">
            <button onclick="updateCartQuantity('${item.product.id}', -1)">-</button>
            <span>${item.quantity}</span>
            <button onclick="updateCartQuantity('${item.product.id}', 1)">+</button>
          </div>
          <button class="btn-remove" onclick="removeFromCart('${item.product.id}')">🗑</button>
        </div>
      </div>
    </div>
  `).join('');
  
  updateCartTotals();
}

function updateCartTotals() {
  const isEmpty = cart.length === 0;
  const subtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const deliveryFee = isEmpty || subtotal >= CONFIG.freeDeliveryThreshold ? 0 : CONFIG.deliveryFee;
  const total = subtotal + deliveryFee;
  
  document.getElementById('cartSubtotal').textContent = formatPrice(subtotal);
  document.getElementById('cartDelivery').textContent = formatPrice(deliveryFee);
  document.getElementById('cartTotal').textContent = formatPrice(total);
  
  const deliveryInfo = document.getElementById('deliveryInfo');
  deliveryInfo.hidden = isEmpty;
  if (isEmpty) {
    deliveryInfo.textContent = '';
    deliveryInfo.classList.remove('free');
    return;
  }
  if (deliveryFee === 0) {
    deliveryInfo.innerHTML = '🎉 <strong>Parabéns!</strong> Você ganhou frete GRÁTIS!';
    deliveryInfo.classList.add('free');
  } else {
    const remaining = CONFIG.freeDeliveryThreshold - subtotal;
    deliveryInfo.innerHTML = `Faltam <strong>${formatPrice(remaining)}</strong> para frete grátis`;
    deliveryInfo.classList.remove('free');
  }
}

// Checkout
function createRequestId() {
  if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
  if (!window.crypto?.getRandomValues) return null;

  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function openCheckout() {
  if (cart.length === 0) {
    showNotification('Adicione produtos ao carrinho primeiro!', 'warning');
    return;
  }
  if (!checkoutRequestId) {
    checkoutRequestId = createRequestId();
    document.getElementById('checkoutDataConsent').checked = false;
  }
  if (!checkoutRequestId) {
    showNotification('Este navegador não permite registrar o pedido com segurança. Atualize o navegador e tente novamente.', 'error');
    return;
  }
  
  toggleCart();
  
  const modal = document.getElementById('checkoutModal');
  const summary = document.getElementById('checkoutSummary');
  
  const subtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const deliveryFee = subtotal >= CONFIG.freeDeliveryThreshold ? 0 : CONFIG.deliveryFee;
  const total = subtotal + deliveryFee;
  
  summary.innerHTML = `
    <div class="checkout-summary-item">
      <span>${cart.reduce((sum, item) => sum + item.quantity, 0)} itens</span>
      <span>${formatPrice(subtotal)}</span>
    </div>
    <div class="checkout-summary-item">
      <span>Entrega</span>
      <span style="color: ${deliveryFee === 0 ? 'var(--success)' : ''}">${deliveryFee === 0 ? 'GRÁTIS' : formatPrice(deliveryFee)}</span>
    </div>
    <div class="checkout-summary-item total">
      <span>Total</span>
      <span>${formatPrice(total)}</span>
    </div>
  `;
  
  modal.classList.add('active');
}

function closeCheckout() {
  if (checkoutSubmitting) return;
  document.getElementById('checkoutModal').classList.remove('active');
  checkoutCoordinates = null;
  checkoutRequestId = null;
  const locationStatus = document.getElementById('checkoutLocationStatus');
  if (locationStatus) {
    locationStatus.textContent = 'Opcional: sua localização só será compartilhada após sua autorização.';
  }
}

function formatCheckoutPhone(input) {
  let digits = input.value.replace(/\D/g, '');
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  digits = digits.slice(0, 11);

  if (digits.length <= 2) {
    input.value = digits ? `(${digits}` : '';
    return;
  }

  const areaCode = digits.slice(0, 2);
  const subscriber = digits.slice(2);
  const prefixLength = subscriber.length > 8 ? 5 : 4;
  input.value = `(${areaCode}) ${subscriber.slice(0, prefixLength)}${
    subscriber.length > prefixLength ? `-${subscriber.slice(prefixLength)}` : ''
  }`;
}

function formatCheckoutCep(input) {
  const digits = input.value.replace(/\D/g, '').slice(0, 8);
  input.value = digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
  checkoutCepRequestId += 1;
  lastCheckoutCepLookup = '';

  const status = document.getElementById('checkoutCepStatus');
  if (status) status.textContent = '';
  if (digits.length === 8) return lookupCheckoutCep();
}

async function lookupCheckoutCep() {
  const input = document.getElementById('checkoutCep');
  const cep = input.value.replace(/\D/g, '');
  const status = document.getElementById('checkoutCepStatus');
  if (cep.length !== 8 || cep === lastCheckoutCepLookup) return;

  lastCheckoutCepLookup = cep;
  const requestId = ++checkoutCepRequestId;
  if (status) status.textContent = 'Consultando CEP...';

  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    if (!response.ok) throw new Error(`Consulta de CEP falhou (HTTP ${response.status}).`);
    const data = await response.json();
    if (requestId !== checkoutCepRequestId) return;
    if (data?.erro) {
      lastCheckoutCepLookup = '';
      if (status) status.textContent = 'CEP não encontrado. Preencha o endereço manualmente.';
      return;
    }

    const address = [
      data.logradouro,
      data.bairro,
      [data.localidade, data.uf].filter(Boolean).join(' - '),
    ].filter(Boolean).join(', ');
    const addressInput = document.getElementById('checkoutAddress');
    if (address && (!addressInput.value || addressInput.value === checkoutCepAutofilledAddress)) {
      addressInput.value = address;
      checkoutCepAutofilledAddress = address;
      if (status) status.textContent = 'Endereço preenchido. Confira e informe o número.';
    } else if (status) {
      status.textContent = 'CEP localizado. Confira se o endereço corresponde ao CEP.';
    }
  } catch {
    if (requestId !== checkoutCepRequestId) return;
    lastCheckoutCepLookup = '';
    if (status) status.textContent = 'Não foi possível consultar o CEP. Preencha o endereço manualmente.';
  }
}

function requestCheckoutLocation() {
  const status = document.getElementById('checkoutLocationStatus');
  checkoutCoordinates = null;
  if (!navigator.geolocation) {
    status.textContent = 'Este navegador não disponibiliza localização. O endereço ainda será enviado.';
    return;
  }

  status.textContent = 'Aguardando autorização para obter sua localização...';
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      checkoutCoordinates = {
        latitude: coords.latitude,
        longitude: coords.longitude,
      };
      status.textContent = 'Localização autorizada; será enviada pelo WhatsApp e guardada junto do pedido.';
    },
    error => {
      const messages = {
        1: 'Permissão negada. O endereço ainda será enviado.',
        2: 'Localização indisponível. O endereço ainda será enviado.',
        3: 'A solicitação expirou. O endereço ainda será enviado.',
      };
      status.textContent = messages[error.code] || 'Não foi possível obter a localização. O endereço ainda será enviado.';
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
  );
}

async function handleCheckout(e) {
  e.preventDefault();
  if (checkoutSubmitting || !checkoutRequestId) return;

  const consent = document.getElementById('checkoutDataConsent').checked;
  if (!consent) {
    showNotification('Autorize o uso dos dados para registrar o pedido.', 'error');
    return;
  }

  checkoutSubmitting = true;
  const submitButton = document.getElementById('checkoutSubmitButton');
  const originalButtonText = submitButton.textContent;
  submitButton.disabled = true;
  submitButton.textContent = 'Registrando pedido...';
  const whatsappWindow = window.open('about:blank', '_blank');
  if (whatsappWindow) {
    whatsappWindow.document.title = 'Registrando pedido';
    whatsappWindow.document.body.textContent = 'Aguarde enquanto registramos seu pedido...';
  }

  try {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: checkoutRequestId,
        consent,
        customerName: document.getElementById('checkoutName').value,
        customerPhone: document.getElementById('checkoutPhone').value,
        postalCode: document.getElementById('checkoutCep').value,
        address: document.getElementById('checkoutAddress').value,
        addressNumber: document.getElementById('checkoutNumber').value,
        complement: document.getElementById('checkoutComplement').value,
        paymentMethod: document.querySelector('input[name="payment"]:checked').value,
        items: cart.map(item => ({ productId: item.product.id, quantity: item.quantity })),
        latitude: checkoutCoordinates?.latitude ?? null,
        longitude: checkoutCoordinates?.longitude ?? null,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.ok || !data.order?.orderNumber) {
      throw new Error(data?.message || 'Não foi possível registrar o pedido. Tente novamente.');
    }

    const order = data.order;
    const whatsappUrl = buildOrderWhatsAppUrl(order);
    cart = [];
    saveCart();
    checkoutSubmitting = false;
    closeCheckout();

    if (whatsappWindow) whatsappWindow.location.href = whatsappUrl;
    else window.location.assign(whatsappUrl);

    showNotification(`Pedido ${order.orderNumber} registrado! Abrindo o WhatsApp.`);
  } catch (error) {
    if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(`${message} Seu carrinho foi mantido; tente novamente.`, 'error');
  } finally {
    checkoutSubmitting = false;
    submitButton.disabled = false;
    submitButton.textContent = originalButtonText;
  }
}

function buildOrderWhatsAppUrl(order) {
  const paymentLabels = {
    pix: 'PIX',
    dinheiro: 'Espécie',
    cartao: 'Cartão',
  };
  const deliveryAddress = [
    `${order.address}, nº ${order.addressNumber}`,
    order.complement && `Complemento: ${order.complement}`,
    `CEP: ${order.postalCode}`,
  ].filter(Boolean).join(' - ');
  const mapQuery = `${order.address}, nº ${order.addressNumber}, CEP ${order.postalCode}`;
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`;
  const currentLocationUrl = order.latitude !== null && order.longitude !== null
    ? `https://www.google.com/maps/search/?api=1&query=${order.latitude},${order.longitude}`
    : null;
  const items = Array.isArray(order.items) ? order.items : [];
  const message = [
    '*🛍️ Novo Pedido - Loja da Eliane*',
    `*Pedido:* ${order.orderNumber}`,
    '',
    `*Cliente:* ${order.customerName}`,
    `*Telefone:* ${order.customerPhone}`,
    `*Endereço de entrega:* ${deliveryAddress}`,
    `*Mapa do endereço:* ${mapUrl}`,
    ...(currentLocationUrl ? [`*Localização atual:* ${currentLocationUrl}`] : []),
    '',
    '*📦 Produtos:*',
    ...items.map(item =>
      `- ${item.name} (${item.quantity}x) = ${formatPrice(item.lineTotal)}`
    ),
    '',
    '*💰 Resumo:*',
    `Subtotal: ${formatPrice(order.subtotal)}`,
    `Taxa de entrega: ${Number(order.deliveryFee) === 0 ? 'GRÁTIS' : formatPrice(order.deliveryFee)}`,
    `*Total: ${formatPrice(order.total)}*`,
    '',
    `*💳 Forma de pagamento:* ${paymentLabels[order.paymentMethod] || order.paymentMethod}`,
    '',
    'Aguardo confirmação do pedido! 💕',
  ].join('\n');

  return `https://wa.me/${CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`;
}

// Admin
async function openAdmin() {
  document.getElementById('adminModal').classList.add('active');
  showAdminLogin();

  try {
    const res = await fetch('/api/auth/session', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok && data?.ok && data.authenticated) {
      showAdminPanel();
      return;
    }
    if (res.status !== 401) {
      throw new Error(data?.message || 'Não foi possível verificar a sessão administrativa.');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(message, 'error');
  }
}

function closeAdmin() {
  document.getElementById('adminModal').classList.remove('active');
}

function showAdminLogin() {
  document.getElementById('adminLogin').style.display = 'block';
  document.getElementById('adminPanel').style.display = 'none';
}

function showAdminPanel() {
  document.getElementById('adminLogin').style.display = 'none';
  document.getElementById('adminPanel').style.display = 'block';
  switchAdminTab('orders');
  updateAdminStats();
  renderAdminProducts();
  loadAdminOrders();
}

function switchAdminTab(tabName) {
  const tabs = [
    { name: 'orders', buttonId: 'adminOrdersTab', panelId: 'adminOrdersPanel' },
    { name: 'products', buttonId: 'adminProductsTab', panelId: 'adminProductsPanel' },
  ];
  if (!tabs.some(tab => tab.name === tabName)) return;

  for (const tab of tabs) {
    const selected = tab.name === tabName;
    const button = document.getElementById(tab.buttonId);
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.panelId).hidden = !selected;
  }
}

function handleAdminTabKeydown(event) {
  const tabButtons = Array.from(document.querySelectorAll('.admin-tab'));
  const currentIndex = tabButtons.indexOf(event.currentTarget);
  if (currentIndex === -1) return;

  let nextIndex;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabButtons.length;
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabButtons.length) % tabButtons.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = tabButtons.length - 1;
  else return;

  event.preventDefault();
  tabButtons[nextIndex].focus();
  tabButtons[nextIndex].click();
}

async function handleAdminLogin(e) {
  e.preventDefault();
  
  const user = document.getElementById('adminUser').value;
  const pass = document.getElementById('adminPass').value;

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, pass }),
    });
    const data = await res.json();
    if (res.ok && data?.ok) {
      showAdminPanel();
      showNotification('Login realizado com sucesso!');
    } else {
      showNotification(data?.message || 'Falha na autenticação.', 'error');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(`Falha na autenticação: ${message}`, 'error');
  } finally {
    document.getElementById('adminPass').value = '';
  }
}

async function adminLogout() {
  try {
    const res = await fetch('/api/auth/logout', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.message || 'Falha ao encerrar a sessão.');
    }
    adminOrders = [];
    adminOrdersCursor = null;
    adminOrdersHasMore = false;
    updateAdminOrdersPagination();
    showAdminLogin();
    showNotification('Sessão encerrada.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(message, 'error');
  }
}

function updateAdminStats() {
  const total = products.length;
  const available = products.filter(p => p.isAvailable && p.stock > 0).length;
  const lowStock = products.filter(p => p.stock > 0 && p.stock <= 5).length;
  const outOfStock = products.filter(p => !p.isAvailable || p.stock === 0).length;
  
  document.getElementById('adminTotalProducts').textContent = total;
  document.getElementById('adminAvailableProducts').textContent = available;
  document.getElementById('adminLowStockProducts').textContent = lowStock;
  document.getElementById('adminOutOfStockProducts').textContent = outOfStock;
}

function renderAdminProducts() {
  const container = document.getElementById('adminProducts');
  
  container.innerHTML = sortProductsAlphabetically(products).map(product => `
    <div class="admin-product-item">
      <img src="${product.image}" alt="${product.name}">
      <div class="admin-product-info">
        <h4>${product.name}</h4>
        <span>${product.brand} • ${categories[product.category]}</span>
      </div>
      <span class="admin-product-price">${formatPrice(product.price)}</span>
      <div class="admin-product-actions">
        <button class="btn-edit" onclick="editProduct('${product.id}')">✏</button>
        <button class="btn-delete" onclick="deleteProduct('${product.id}')">🗑</button>
      </div>
    </div>
  `).join('');
}

const ORDER_STATUS_LABELS = {
  received: 'Recebido',
  confirmed: 'Confirmado',
  preparing: 'Em preparação',
  out_for_delivery: 'Saiu para entrega',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

function normalizeWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) return digits;
  return null;
}

function buildOrderStatusWhatsAppUrl(order) {
  const phone = normalizeWhatsAppPhone(order.customerPhone);
  if (!phone) return null;

  const firstName = String(order.customerName || '').trim().split(/\s+/)[0];
  const greeting = firstName ? `Olá, ${firstName}!` : 'Olá!';
  const status = ORDER_STATUS_LABELS[order.status] || 'atualizado';
  const message = `${greeting} O status do seu pedido ${order.orderNumber} foi atualizado para: ${status}.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function filterAdminOrders(orders, query, status) {
  const search = query.trim().toLocaleLowerCase('pt-BR');
  const searchDigits = search.replace(/\D/g, '');

  return orders.filter(order => {
    if (status && order.status !== status) return false;
    if (!search) return true;

    const orderNumber = String(order.orderNumber || '').toLocaleLowerCase('pt-BR');
    const customerName = String(order.customerName || '').toLocaleLowerCase('pt-BR');
    const customerPhone = String(order.customerPhone || '');
    const phoneDigits = customerPhone.replace(/\D/g, '');
    const internationalPhoneDigits = normalizeWhatsAppPhone(customerPhone) || phoneDigits;

    return orderNumber.includes(search)
      || customerName.includes(search)
      || customerPhone.toLocaleLowerCase('pt-BR').includes(search)
      || (searchDigits && (phoneDigits.includes(searchDigits) || internationalPhoneDigits.includes(searchDigits)));
  });
}

async function loadAdminOrders({ append = false } = {}) {
  const container = document.getElementById('adminOrders');
  if (!container || adminOrdersLoading) return;
  if (append && (!adminOrdersHasMore || !adminOrdersCursor)) return;

  if (!append) {
    adminOrders = [];
    adminOrdersCursor = null;
    adminOrdersHasMore = false;
    container.innerHTML = '<p class="admin-orders-empty">Carregando pedidos...</p>';
    const results = document.getElementById('adminOrderResults');
    if (results) results.textContent = '';
  }
  adminOrdersLoading = true;
  updateAdminOrdersPagination();

  try {
    const url = append ? `/api/orders?cursor=${encodeURIComponent(adminOrdersCursor)}` : '/api/orders';
    const response = await fetch(url, { cache: 'no-store' });
    const data = await response.json().catch(() => null);
    if (response.status === 401) {
      showAdminLogin();
      throw new Error('Sua sessão expirou. Entre novamente para ver os pedidos.');
    }
    if (!response.ok || !data?.ok || !Array.isArray(data.items)
      || typeof data.hasMore !== 'boolean'
      || (data.hasMore && (typeof data.nextCursor !== 'string' || !data.nextCursor))
      || (!data.hasMore && data.nextCursor !== null)) {
      throw new Error(data?.message || 'Não foi possível carregar os pedidos.');
    }

    if (append) {
      const existingIds = new Set(adminOrders.map(order => order.id));
      adminOrders = [...adminOrders, ...data.items.filter(order => !existingIds.has(order.id))];
    } else {
      adminOrders = data.items;
    }
    adminOrdersCursor = data.nextCursor;
    adminOrdersHasMore = data.hasMore;
    renderAdminOrders();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    if (!append) {
      container.innerHTML = `<p class="admin-orders-empty">${escapeHtml(message)}</p>`;
      const results = document.getElementById('adminOrderResults');
      if (results) results.textContent = '';
    }
    showNotification(message, 'error');
  } finally {
    adminOrdersLoading = false;
    updateAdminOrdersPagination();
  }
}

function loadMoreAdminOrders() {
  return loadAdminOrders({ append: true });
}

function updateAdminOrdersPagination() {
  const pagination = document.getElementById('adminOrdersPagination');
  const button = document.getElementById('loadMoreAdminOrders');
  if (!pagination || !button) return;

  pagination.hidden = !adminOrdersHasMore;
  button.disabled = adminOrdersLoading;
  button.textContent = adminOrdersLoading ? 'Carregando pedidos...' : 'Carregar mais pedidos';
}

function renderAdminOrders() {
  const container = document.getElementById('adminOrders');
  if (!container) return;
  const results = document.getElementById('adminOrderResults');
  const search = document.getElementById('adminOrderSearch')?.value || '';
  const status = document.getElementById('adminOrderStatusFilter')?.value || '';
  const filteredOrders = filterAdminOrders(adminOrders, search, status);

  if (results) {
    results.textContent = adminOrders.length
      ? `Exibindo ${filteredOrders.length} de ${adminOrders.length} pedidos${adminOrdersHasMore ? ' carregados' : ''}`
      : '';
  }
  updateAdminOrdersPagination();
  if (adminOrders.length === 0) {
    container.innerHTML = '<p class="admin-orders-empty">Ainda não há pedidos registrados.</p>';
    return;
  }
  if (filteredOrders.length === 0) {
    const message = adminOrdersHasMore
      ? 'Nenhum pedido nas páginas carregadas. Carregue mais para pesquisar pedidos antigos.'
      : 'Nenhum pedido corresponde à busca ou aos filtros.';
    container.innerHTML = `<p class="admin-orders-empty">${message}</p>`;
    return;
  }

  container.innerHTML = filteredOrders.map(order => {
    const items = Array.isArray(order.items) ? order.items : [];
    const orderDate = new Date(Number(order.createdAt));
    const dateLabel = Number.isFinite(orderDate.getTime())
      ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(orderDate)
      : 'Data indisponível';
    const reservationLabel = order.status === 'received'
      ? order.reservationExpired
        ? 'Reserva expirada — confirme novamente a disponibilidade'
        : `Estoque reservado até ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(Number(order.reservationExpiresAt))}`
      : '';
    const whatsappPhone = normalizeWhatsAppPhone(order.customerPhone);
    const whatsappUrl = buildOrderStatusWhatsAppUrl(order);
    const address = [
      `${order.address}, nº ${order.addressNumber}`,
      order.complement && `Complemento: ${order.complement}`,
      `CEP: ${order.postalCode}`,
    ].filter(Boolean).join(' - ');
    const hasCoordinates = Number.isFinite(Number(order.latitude))
      && Number.isFinite(Number(order.longitude))
      && order.latitude !== null
      && order.longitude !== null;
    const mapUrl = hasCoordinates
      ? `https://www.google.com/maps/search/?api=1&query=${Number(order.latitude)},${Number(order.longitude)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.address}, ${order.addressNumber}, ${order.postalCode}`)}`;
    const statusOptions = Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => `
      <option value="${value}" ${order.status === value ? 'selected' : ''}>${label}</option>
    `).join('');

    return `
      <article class="admin-order-card">
        <div class="admin-order-heading">
          <div>
            <div class="admin-order-number">${escapeHtml(order.orderNumber)}</div>
            <div class="admin-order-date">${escapeHtml(dateLabel)}</div>
            ${reservationLabel ? `<div class="admin-order-date">${escapeHtml(reservationLabel)}</div>` : ''}
          </div>
          <div class="admin-order-actions">
            <select class="admin-order-status" data-order-id="${escapeHtml(order.id)}"
              data-current-status="${escapeHtml(order.status)}" aria-label="Status do pedido ${escapeHtml(order.orderNumber)}">
              ${statusOptions}
            </select>
            <button type="button" class="admin-order-delete" data-delete-order-id="${escapeHtml(order.id)}"
              aria-label="Excluir pedido ${escapeHtml(order.orderNumber)}">Excluir</button>
          </div>
        </div>
        <div class="admin-order-contact">
          <strong>${escapeHtml(order.customerName)}</strong>
          ${whatsappPhone ? `<a href="https://wa.me/${whatsappPhone}" target="_blank" rel="noopener">${escapeHtml(order.customerPhone)}</a>` : escapeHtml(order.customerPhone)}
        </div>
        <p class="admin-order-address">${escapeHtml(address)}</p>
        <div class="admin-order-links">
          <a href="${mapUrl}" target="_blank" rel="noopener">Ver endereço no mapa</a>
          ${hasCoordinates ? '<span class="admin-order-date">GPS autorizado</span>' : ''}
          ${whatsappUrl ? `<a class="admin-order-whatsapp" href="${escapeHtml(whatsappUrl)}" target="_blank" rel="noopener">Avisar cliente no WhatsApp</a>` : ''}
        </div>
        <ul class="admin-order-items">
          ${items.map(item => `<li>${escapeHtml(item.quantity)}x ${escapeHtml(item.name)} — ${formatPrice(item.lineTotal)}</li>`).join('')}
        </ul>
        <div class="admin-order-total">
          <span>${escapeHtml({ pix: 'PIX', dinheiro: 'Espécie', cartao: 'Cartão' }[order.paymentMethod] || order.paymentMethod)}</span>
          <span>${formatPrice(order.total)}</span>
        </div>
      </article>
    `;
  }).join('');

  container.querySelectorAll('.admin-order-status').forEach(select => {
    select.addEventListener('change', () => updateAdminOrderStatus(select));
  });
  container.querySelectorAll('[data-delete-order-id]').forEach(button => {
    button.addEventListener('click', () => deleteAdminOrder(button.dataset.deleteOrderId));
  });
}

function clearAdminOrderFilters() {
  document.getElementById('adminOrderSearch').value = '';
  document.getElementById('adminOrderStatusFilter').value = '';
  renderAdminOrders();
}

async function updateAdminOrderStatus(select) {
  const orderId = select.dataset.orderId;
  const previousStatus = select.dataset.currentStatus;
  select.disabled = true;

  try {
    const response = await fetch(`/api/orders?id=${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: select.value }),
    });
    const data = await response.json().catch(() => null);
    if (response.status === 401) {
      showAdminLogin();
      throw new Error('Sua sessão expirou. Entre novamente para atualizar o pedido.');
    }
    if (!response.ok || !data?.ok || !data.item) {
      throw new Error(data?.message || 'Não foi possível atualizar o pedido.');
    }
    const orderIndex = adminOrders.findIndex(order => order.id === orderId);
    if (orderIndex !== -1) adminOrders[orderIndex] = data.item;
    renderAdminOrders();
    showNotification(`Status atualizado: ${ORDER_STATUS_LABELS[data.item.status] || data.item.status}.`);
    try {
      await refreshProductsAfterOrderChange();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro inesperado';
      showNotification(`Status atualizado, mas não foi possível atualizar o estoque exibido: ${message}`, 'warning');
    }
  } catch (error) {
    select.value = previousStatus;
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(message, 'error');
  } finally {
    if (select.isConnected) select.disabled = false;
  }
}

async function deleteAdminOrder(orderId) {
  const order = adminOrders.find(item => item.id === orderId);
  if (!order || !confirm(`Excluir o pedido ${order.orderNumber}? Esta ação não pode ser desfeita.`)) return;

  try {
    const response = await fetch(`/api/orders?id=${encodeURIComponent(orderId)}`, { method: 'DELETE' });
    const data = await response.json().catch(() => null);
    if (response.status === 401) {
      showAdminLogin();
      throw new Error('Sua sessão expirou. Entre novamente para excluir o pedido.');
    }
    if (!response.ok || !data?.ok) {
      throw new Error(data?.message || 'Não foi possível excluir o pedido.');
    }
    adminOrders = adminOrders.filter(item => item.id !== orderId);
    renderAdminOrders();
    showNotification(`Pedido ${order.orderNumber} excluído.`);
    try {
      await refreshProductsAfterOrderChange();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro inesperado';
      showNotification(`Pedido excluído, mas não foi possível atualizar o estoque exibido: ${message}`, 'warning');
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erro inesperado';
    showNotification(message, 'error');
  }
}

async function refreshProductsAfterOrderChange() {
  const response = await fetch('/api/products');
  const data = await response.json();
  if (!response.ok || !data?.ok || !Array.isArray(data.items)) {
    throw new Error(data?.message || 'Falha ao carregar o catálogo.');
  }
  products = data.items;
  saveProducts();
  renderProducts();
  renderNewArrivals();
  updateAdminStats();
  renderAdminProducts();
}

function showAddProductForm() {
  resetImageUpload();
  editingProductId = null;
  document.getElementById('productFormTitle').textContent = 'Novo Produto';
  document.getElementById('editProductId').value = '';
  document.getElementById('productName').value = '';
  document.getElementById('productDesc').value = '';
  document.getElementById('productPrice').value = '';
  document.getElementById('productStock').value = '';
  document.getElementById('productCategory').value = 'perfumes';
  document.getElementById('productBrand').value = 'Natura';
  document.getElementById('productImage').value = '';
  const fileInput = document.getElementById('productImageFile');
  const preview = document.getElementById('productImagePreview');
  if (fileInput) {
    fileInput.value = '';
    fileInput.required = true;
    fileInput.onchange = handleImageFileChange;
  }
  if (preview) {
    preview.innerHTML = '';
  }
  document.getElementById('productAvailable').checked = true;
  
  document.getElementById('productFormModal').classList.add('active');
}

function editProduct(productId) {
  const product = products.find(p => p.id === productId);
  if (!product) return;
  
  resetImageUpload();
  editingProductId = productId;
  document.getElementById('productFormTitle').textContent = 'Editar Produto';
  document.getElementById('editProductId').value = productId;
  document.getElementById('productName').value = product.name;
  document.getElementById('productDesc').value = product.description;
  document.getElementById('productPrice').value = product.price;
  document.getElementById('productStock').value = product.physicalStock ?? product.stock;
  document.getElementById('productCategory').value = product.category;
  document.getElementById('productBrand').value = product.brand;
  document.getElementById('productImage').value = product.image;
  document.getElementById('productAvailable').checked = product.isAvailable;
  const fileInput = document.getElementById('productImageFile');
  const preview = document.getElementById('productImagePreview');
  if (fileInput) {
    fileInput.value = '';
    fileInput.required = false;
    fileInput.onchange = handleImageFileChange;
  }
  if (preview) {
    setImagePreview(product.image);
  }
  
  document.getElementById('productFormModal').classList.add('active');
}

function closeProductForm() {
  document.getElementById('productFormModal').classList.remove('active');
}

async function handleProductFormSubmit(e) {
  e.preventDefault();

  let submittedUploadVersion;
  do {
    submittedUploadVersion = imageUploadVersion;
    await imageUploadPromise;
  } while (submittedUploadVersion !== imageUploadVersion);
  if (imageUploadFailed) {
    showNotification('A imagem não foi enviada. Selecione-a novamente antes de salvar.', 'error');
    return;
  }
  
  const productData = {
    name: document.getElementById('productName').value,
    description: document.getElementById('productDesc').value,
    price: parseFloat(document.getElementById('productPrice').value),
    stock: parseInt(document.getElementById('productStock').value),
    category: document.getElementById('productCategory').value,
    brand: document.getElementById('productBrand').value,
    image: document.getElementById('productImage').value,
    isAvailable: document.getElementById('productAvailable').checked,
  };
  
  try {
    if (editingProductId) {
      const res = await fetch(`/api/products?id=${encodeURIComponent(editingProductId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        const index = products.findIndex(p => p.id === editingProductId);
        if (index !== -1) products[index] = data.item;
        showNotification('Produto atualizado!');
      } else {
        throw new Error(data?.message || 'Falha ao atualizar');
      }
    } else {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        products.unshift(data.item);
        showNotification('Produto criado!');
      } else {
        throw new Error(data?.message || 'Falha ao criar');
      }
    }
  } catch (error) {
    if (navigator.onLine) {
      const message = error instanceof Error ? error.message : 'Erro inesperado';
      showNotification(`Não foi possível salvar no servidor: ${message}`, 'error');
      return;
    }
    if (editingProductId) {
      const index = products.findIndex(p => p.id === editingProductId);
      if (index !== -1) products[index] = { ...products[index], ...productData };
      showNotification('Salvo apenas neste dispositivo (sem conexão).', 'warning');
    } else {
      const createdAt = Date.now();
      const newProduct = { id: createdAt.toString(), ...productData, createdAt, updatedAt: createdAt };
      products.unshift(newProduct);
      showNotification('Salvo apenas neste dispositivo (sem conexão).', 'warning');
    }
  }
  
  saveProducts();
  renderProducts();
  renderNewArrivals();
  updateAdminStats();
  renderAdminProducts();
  closeProductForm();
}

async function deleteProduct(productId) {
  if (!confirm('Tem certeza que deseja excluir este produto?')) return;
  try {
    const res = await fetch(`/api/products?id=${encodeURIComponent(productId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || !data?.ok) throw new Error(data?.message || 'Falha ao excluir');
  } catch (error) {
    if (navigator.onLine) {
      const message = error instanceof Error ? error.message : 'Erro inesperado';
      showNotification(`Não foi possível excluir no servidor: ${message}`, 'error');
      return;
    }
    showNotification('Excluído apenas neste dispositivo (sem conexão).', 'warning');
  }
  products = products.filter(p => p.id !== productId);
  saveProducts();
  renderProducts();
  renderNewArrivals();
  updateAdminStats();
  renderAdminProducts();
  showNotification('Produto excluído!');
}

// Slider
function initSlider() {
  const hero = document.getElementById('home');
  const slider = document.getElementById('heroSlider');
  const dots = document.getElementById('sliderDots');
  if (!hero || !slider || !dots) return;
  
  const slides = Array.from(slider.querySelectorAll('.slide'));
  dots.innerHTML = slides.map((slide, i) =>
    `<button type="button" class="${i === currentSlide ? 'active' : ''}" aria-label="Mostrar banner: ${escapeHtml(slide.querySelector('h2')?.textContent || `Slide ${i + 1}`)}" aria-pressed="${i === currentSlide}" onclick="goToSlide(${i})"></button>`
  ).join('');
  
  setActiveSlide(currentSlide);

  hero.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    sliderIsHovered = true;
    pauseSliderRotation();
  });
  hero.addEventListener('pointerleave', event => {
    if (event.pointerType === 'touch') return;
    sliderIsHovered = false;
    resumeSliderRotation();
  });
  hero.addEventListener('focusin', () => {
    sliderHasFocus = true;
    pauseSliderRotation();
  });
  hero.addEventListener('focusout', event => {
    if (hero.contains(event.relatedTarget)) return;
    sliderHasFocus = false;
    resumeSliderRotation(2000);
  });
  hero.addEventListener('pointerdown', () => {
    sliderPointerDown = true;
    pauseSliderRotation();
  });
  window.addEventListener('pointerup', () => {
    if (!sliderPointerDown) return;
    sliderPointerDown = false;
    resumeSliderRotation(2000);
  });
  window.addEventListener('pointercancel', () => {
    if (!sliderPointerDown) return;
    sliderPointerDown = false;
    resumeSliderRotation(2000);
  });

  resumeSliderRotation();
}

function changeSlide(direction) {
  setActiveSlide(currentSlide + direction);
}

function goToSlide(index) {
  setActiveSlide(index);
}

function setActiveSlide(index) {
  const slides = Array.from(document.querySelectorAll('#heroSlider .slide'));
  if (slides.length === 0) return;

  currentSlide = ((index % slides.length) + slides.length) % slides.length;
  slides.forEach((slide, slideIndex) => {
    const isActive = slideIndex === currentSlide;
    slide.classList.toggle('active', isActive);
    slide.setAttribute('aria-hidden', String(!isActive));
    slide.inert = !isActive;
  });

  document.querySelectorAll('#sliderDots button').forEach((dot, dotIndex) => {
    const isActive = dotIndex === currentSlide;
    dot.classList.toggle('active', isActive);
    dot.setAttribute('aria-pressed', String(isActive));
  });
}

function pauseSliderRotation() {
  clearInterval(sliderInterval);
  clearTimeout(sliderResumeTimeout);
  sliderInterval = null;
  sliderResumeTimeout = null;
}

function resumeSliderRotation(delay = 0) {
  clearTimeout(sliderResumeTimeout);
  sliderResumeTimeout = null;
  if (sliderIsHovered || sliderHasFocus || sliderPointerDown) return;

  sliderResumeTimeout = setTimeout(() => {
    sliderResumeTimeout = null;
    if (sliderIsHovered || sliderHasFocus || sliderPointerDown) return;
    clearInterval(sliderInterval);
    sliderInterval = setInterval(() => changeSlide(1), 5000);
  }, delay);
}

// Header scroll
function initHeader() {
  const header = document.getElementById('header');
  
  window.addEventListener('scroll', () => {
    if (window.scrollY > 50) {
      header.classList.add('scrolled');
    } else {
      header.classList.remove('scrolled');
    }
  });
}

function initScrollNavigation() {
  const button = document.getElementById('scrollNavigation');

  const updateDirection = () => {
    const atBottom = window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 64;

    button.classList.toggle('at-bottom', atBottom);
    button.setAttribute('aria-label', atBottom ? 'Voltar ao topo' : 'Rolar para baixo');
  };

  button.addEventListener('click', () => {
    const atBottom = window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 64;

    window.scrollTo({
      top: atBottom ? 0 : window.scrollY + window.innerHeight * 0.85,
      behavior: 'smooth',
    });
  });

  window.addEventListener('scroll', updateDirection, { passive: true });
  window.addEventListener('resize', updateDirection);
  updateDirection();
}

// Mobile menu
function toggleMenu() {
  document.getElementById('mobileMenu').classList.toggle('active');
}

// Contato
function handleContactSubmit(e) {
  e.preventDefault();
  showNotification('Mensagem enviada! Entraremos em contato em breve.');
  e.target.reset();
}

// Utilidades
function formatPrice(price) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(price);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function showNotification(message, type = 'success') {
  // Cria elemento de notificação
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    top: 100px;
    right: 20px;
    padding: 16px 24px;
    background: ${type === 'error' ? '#ef4444' : type === 'warning' ? '#f97316' : '#f2a0a0'};
    color: white;
    border-radius: 12px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.15);
    z-index: 2000;
    font-size: 14px;
    animation: slideIn 0.3s ease;
  `;
  notification.textContent = message;
  
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease';
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

function handleImageFileChange() {
  const input = document.getElementById('productImageFile');
  const file = input?.files?.[0];
  if (!file) return;

  const uploadVersion = ++imageUploadVersion;
  imageUploadFailed = false;
  imageUploadPromise = (async () => {
    try {
      const res = await fetch(`/api/upload?filename=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.url) {
        throw new Error(data?.message || `Falha no upload (HTTP ${res.status}).`);
      }
      if (uploadVersion !== imageUploadVersion) return;

      const hidden = document.getElementById('productImage');
      if (hidden) hidden.value = data.url;
      setImagePreview(data.url);
      showNotification('Imagem enviada com sucesso!');
    } catch (error) {
      if (uploadVersion !== imageUploadVersion) return;
      if (navigator.onLine) {
        imageUploadFailed = true;
        const message = error instanceof Error ? error.message : 'Erro inesperado no upload.';
        showNotification(`Não foi possível enviar a imagem: ${message}`, 'error');
        return;
      }

      try {
        const imageData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('Não foi possível ler a imagem.'));
          };
          reader.onerror = () => reject(reader.error || new Error('Não foi possível ler a imagem.'));
          reader.readAsDataURL(file);
        });
        if (uploadVersion !== imageUploadVersion) return;

        const hidden = document.getElementById('productImage');
        if (hidden) hidden.value = imageData;
        setImagePreview(imageData);
        showNotification('Imagem disponível apenas neste dispositivo (offline).', 'warning');
      } catch {
        if (uploadVersion !== imageUploadVersion) return;
        imageUploadFailed = true;
        showNotification('Não foi possível carregar a imagem.', 'error');
      }
    }
  })();
}

function resetImageUpload() {
  imageUploadVersion += 1;
  imageUploadPromise = Promise.resolve();
  imageUploadFailed = false;
}

function setImagePreview(src) {
  const preview = document.getElementById('productImagePreview');
  if (!preview) return;
  if (!src) {
    preview.innerHTML = '';
    return;
  }
  preview.innerHTML = `
    <div class="product-image" style="margin-top: 10px;">
      <img src="${src}" alt="Prévia da imagem">
    </div>
  `;
}
const style = document.createElement('style');
style.textContent = `
  @keyframes slideIn {
    from { transform: translateX(100%); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  }
  @keyframes slideOut {
    from { transform: translateX(0); opacity: 1; }
    to { transform: translateX(100%); opacity: 0; }
  }
`;
document.head.appendChild(style);
