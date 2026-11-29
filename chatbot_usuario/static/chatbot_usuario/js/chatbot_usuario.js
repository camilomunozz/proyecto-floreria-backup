document.addEventListener("DOMContentLoaded", () => {

    // =========================================
    // CONFIGURACIÓN
    // =========================================

    const API_URL = "/chatbot_usuario/api/chat/";
    const CART_URL = "/carrito/agregar/";

    const toggleButton = document.getElementById("chatbot-toggle");
    const chatWindow = document.getElementById("chatbot-window");
    const closeButton = document.getElementById("chatbot-close");
    const messagesContainer = document.getElementById("chatbot-messages");
    const chatForm = document.getElementById("chatbot-form");
    const chatInput = document.getElementById("chatbot-input");
    const sendButton = document.getElementById("chatbot-send");

    if (
        !toggleButton ||
        !chatWindow ||
        !closeButton ||
        !messagesContainer ||
        !chatForm ||
        !chatInput
    ) {
        console.error("FlowerView: No se encontraron todos los elementos del chatbot.");
        return;
    }

    let isSending = false;

    let cooldownTimer = null;

    const STORAGE_KEY = "flowerview_chat_v1";
    const MAX_HISTORY = 6;         

    let state = { messages: [], name: "", recommended: [], open: false };

    try {
        const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
        if (saved && Array.isArray(saved.messages)) state = { ...state, ...saved };
    } catch (e) {}

    function saveState() {
        try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    }

    function detectName(text) {
        const m = text.match(/(?:me llamo|mi nombre es)\s+([A-Za-zÁÉÍÓÚáéíóúÑñ]{2,20})/i);
        return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : "";
    }

    function startCooldown(seconds) {
        const originalPlaceholder = chatInput.placeholder;
        let remaining = seconds;

        chatInput.disabled = true;
        if (sendButton) sendButton.disabled = true;
        chatInput.placeholder = `Espera ${remaining} s...`;

        cooldownTimer = setInterval(() => {
            remaining--;

            if (remaining > 0) {
                chatInput.placeholder = `Espera ${remaining} s...`;
                return;
            }

            clearInterval(cooldownTimer);
            cooldownTimer = null;

            chatInput.disabled = false;
            if (sendButton) sendButton.disabled = false;
            chatInput.placeholder = originalPlaceholder;
            chatInput.focus();
        }, 1000);
    }

    // =========================================
    // ABRIR Y CERRAR CHATBOT
    // =========================================

    function openChat() {
        state.open = true;
        saveState();
        chatWindow.hidden = false;
        chatWindow.classList.add("active");
        toggleButton.setAttribute("aria-expanded", "true");

        chatInput.focus();
    }

    function closeChat() {
        state.open = false;
        saveState();
        chatWindow.hidden = true;
        chatWindow.classList.remove("active");
        toggleButton.setAttribute("aria-expanded", "false");
    }

    toggleButton.addEventListener("click", openChat);
    closeButton.addEventListener("click", closeChat);

    // =========================================
    // CSRF
    // =========================================

    function getCsrfToken() {
        const csrfInput = chatForm.querySelector(
            '[name="csrfmiddlewaretoken"]'
        );

        return csrfInput ? csrfInput.value : "";
    }

    // =========================================
    // MENSAJES
    // =========================================

    function addMessage(text, sender = "chatbot-message-bot") {
        const message = document.createElement("div");

        message.classList.add("chatbot-message", sender);
        message.textContent = text;

        messagesContainer.appendChild(message);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;

        return message;
    }

    // =========================================
    // INDICADOR DE ESCRITURA
    // =========================================

    function showTypingIndicator() {
        const indicator = document.createElement("div");

        indicator.classList.add(
            "chatbot-message",
            "chatbot-message-bot"
        );

        indicator.id = "chatbot-typing";
        indicator.textContent = "FlowerView está escribiendo...";

        messagesContainer.appendChild(indicator);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function removeTypingIndicator() {
        const indicator = document.getElementById("chatbot-typing");

        if (indicator) {
            indicator.remove();
        }
    }

    // =========================================
    // FORMATO DE PRECIOS
    // =========================================

    function formatPrice(price) {
        const amount = Number(price);

        if (!Number.isFinite(amount)) {
            return "$" + price;
        }

        return new Intl.NumberFormat("es-CL", {
            style: "currency",
            currency: "CLP",
            maximumFractionDigits: 0
        }).format(amount);
    }

    // =========================================
    // ACTUALIZAR CONTADOR DEL CARRITO
    // =========================================

    function updateCartCounter(cantidad) {
        const counter = document.getElementById("cantidad_carrito");

        if (counter) {
            counter.textContent = cantidad;
        }

        localStorage.setItem("cart_count", String(cantidad));
    }

    // =========================================
    // CREAR TARJETA DE PRODUCTO
    // =========================================

    function createProductCard(product) {
        const card = document.createElement("div");
        card.classList.add("chatbot-product-card");

        // Imagen
        const imageContainer = document.createElement("div");
        imageContainer.classList.add("chatbot-product-image-container");

        const image = document.createElement("img");

        image.classList.add("chatbot-product-image");
        image.alt = product.nombre || "Producto FlowerView";
        image.loading = "lazy";

        if (product.imagen) {
            image.src = product.imagen;
        } else {
            imageContainer.classList.add("no-image");
        }

        imageContainer.appendChild(image);

        // Información
        const information = document.createElement("div");
        information.classList.add("chatbot-product-information");

        const name = document.createElement("h4");
        name.classList.add("chatbot-product-name");
        name.textContent = product.nombre || "Producto";

        const description = document.createElement("p");
        description.classList.add("chatbot-product-description");
        description.textContent = product.descripcion || "";

        const price = document.createElement("p");
        price.classList.add("chatbot-product-price");
        price.textContent = formatPrice(product.precio);

        // Botón carrito
        const button = document.createElement("button");

        button.type = "button";
        button.classList.add("chatbot-add-cart");
        button.textContent = "Agregar al carrito";

        button.addEventListener("click", () => {
            addToCart(product, button);
        });

        information.appendChild(name);
        information.appendChild(description);
        information.appendChild(price);
        information.appendChild(button);

        card.appendChild(imageContainer);
        card.appendChild(information);

        return card;
    }

    // =========================================
    // MOSTRAR PRODUCTOS
    // =========================================

    function showProducts(products) {
        if (!Array.isArray(products) || products.length === 0) {
            return;
        }

        const container = document.createElement("div");
        container.classList.add("chatbot-products-container");

        const title = document.createElement("h4");

        title.classList.add("chatbot-products-title");
        title.textContent = "Productos recomendados";

        container.appendChild(title);

        products.slice(0, 3).forEach(product => {
            if (product.id) {
                container.appendChild(createProductCard(product));
            }
        });

        if (container.children.length > 1) {
            messagesContainer.appendChild(container);
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
    }

    // =========================================
    // AGREGAR AL CARRITO
    // =========================================

    async function addToCart(product, button) {
        if (button.disabled) {
            return;
        }

        const originalText = button.textContent;

        button.disabled = true;
        button.textContent = "Agregando...";

        try {
            const csrfToken = getCsrfToken();

            if (!csrfToken) {
                throw new Error("No se encontró el token CSRF.");
            }

            const formData = new URLSearchParams();

            formData.append("action", "post");
            formData.append("producto_id", product.id);
            formData.append("cantidad", "1");

            const response = await fetch(CART_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    "X-CSRFToken": csrfToken
                },
                credentials: "same-origin",
                body: formData.toString()
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.error || "No se pudo agregar el producto."
                );
            }

            // Actualizar contador de la navbar
            if (data.cantidad !== undefined) {
                updateCartCounter(data.cantidad);
            }

            button.textContent = "✓ Agregado al carrito";

            addMessage(
                `${data.nombre || product.nombre} se agregó a tu carrito. 🌷`
            );

        } catch (error) {
            console.error("Error al agregar al carrito:", error);

            button.disabled = false;
            button.textContent = originalText;

            addMessage(
                "No pudimos agregar el producto al carrito. Inténtalo nuevamente."
            );
        }
    }

    // =========================================
    // ESTILIZAR MENSAJE
    // =========================================
    function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function addBotMessage(text, products = []) {
    const message = document.createElement("div");
    message.classList.add("chatbot-message", "chatbot-message-bot");

    // Quita el Markdown de negritas que a veces escribe el modelo
    text = text.replace(/\*\*/g, "");

    const names = (products || [])
        .map(p => p.nombre)
        .filter(Boolean)
        .sort((a, b) => b.length - a.length)
        .map(escapeRegExp);

    const pricePattern =
        "\\$\\s?\\d+(?:[.,\\s]\\d{3})*|\\d+(?:[.,\\s]\\d{3})*\\s?(?:pesos|CLP)";

    const pattern = names.length
        ? `(${names.join("|")}|${pricePattern})`
        : `(${pricePattern})`;

    text.split(new RegExp(pattern, "gi")).forEach((chunk, index) => {
        if (!chunk) return;

        if (index % 2 === 1) {
            const span = document.createElement("span");
            const esPrecio = /\d/.test(chunk);
            span.classList.add(esPrecio ? "chatbot-inline-price" : "chatbot-inline-name");
            span.textContent = chunk;
            message.appendChild(span);
        } else {
            message.appendChild(document.createTextNode(chunk));
        }
    });

    messagesContainer.appendChild(message);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    return message;
    }

    // =========================================
    // ENVIAR MENSAJE
    // =========================================

    async function sendMessage(message) {
        if (!message || isSending) {
            return;
        }

        isSending = true;

        chatInput.disabled = true;

        if (sendButton) {
            sendButton.disabled = true;
        }

        addMessage(message, "chatbot-message-user");
        showTypingIndicator();

        try {
            const historial = state.messages.slice(-MAX_HISTORY).map(m => ({
                role: m.role === "bot" ? "assistant" : "user",
                content: m.text
            }));

            const detected = detectName(message);
            if (detected) { state.name = detected; saveState(); }

            const response = await fetch(API_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-CSRFToken": getCsrfToken()
                },
                credentials: "same-origin",
                body: JSON.stringify({
                    mensaje: message,
                    historial: historial,
                    nombre: state.name,
                    recomendados: state.recommended
                })
            });

            const data = await response.json();

            if (response.status === 429) {
                removeTypingIndicator();
                addMessage(data.error || "Espera unos segundos e inténtalo de nuevo. 🌷");
                startCooldown(data.retry_after || 15);
                return;
            }

            if (!response.ok) {
                throw new Error(
                    data.error || "No se pudo obtener una respuesta."
                );
            }

            removeTypingIndicator();

            if (data.respuesta) {
                addBotMessage(data.respuesta, data.productos);
            }

            showProducts(data.productos);

            state.messages.push({ role: "user", text: message });
            state.messages.push({
                role: "bot",
                text: data.respuesta || "",
                products: data.productos || []
            });

            (data.productos || []).forEach(p => {
                if (p.id && !state.recommended.includes(p.id)) state.recommended.push(p.id);
            });

            state.messages = state.messages.slice(-40);   // tope para no crecer sin límite
            saveState();

        } catch (error) {
            console.error("Error en el chatbot:", error);

            removeTypingIndicator();

            addMessage(
                "Lo siento, ocurrió un problema al procesar tu mensaje. Inténtalo nuevamente. 🌷"
            );

        } finally {
            removeTypingIndicator();

            isSending = false;

            if (!cooldownTimer) {
                chatInput.disabled = false;

                if (sendButton) {
                    sendButton.disabled = false;
                }

                chatInput.focus();
            }
        }
    }

    // =========================================
    // FORMULARIO
    // =========================================

    chatForm.addEventListener("submit", event => {
        event.preventDefault();

        const message = chatInput.value.trim();

        if (!message || isSending) {
            return;
        }

        chatInput.value = "";

        sendMessage(message);
    });


    // Restaurar conversación
    state.messages.forEach(m => {
        if (m.role === "user") {
            addMessage(m.text, "chatbot-message-user");
        } else {
            addBotMessage(m.text, m.products || []);
            showProducts(m.products || []);
        }
    });
    if (state.open) openChat();

});
