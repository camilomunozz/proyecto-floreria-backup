(() => {
    const appEl = document.getElementById('cotizador-app');
    if (!appEl) return;

    const urlEnviar = appEl.dataset.urlEnviar;
    const urlLimpiar = appEl.dataset.urlLimpiar;
    const csrfToken = appEl.dataset.csrf;

    let cotizacionInicial = [];
    try {
        cotizacionInicial = JSON.parse(appEl.dataset.cotizacionInicial || '[]');
    } catch (e) {
        cotizacionInicial = [];
    }

    const chatBox = document.getElementById('chat-box');
    const input = document.getElementById('mensaje-input');
    const btn = document.getElementById('btn-enviar');
    const tbody = document.getElementById('cotizacion-tbody');
    const elNeto = document.getElementById('cot-neto');
    const elIva = document.getElementById('cot-iva');
    const elTotal = document.getElementById('cot-total');
    const btnLimpiar = document.getElementById('btn-limpiar');

    const mensajeInicialChat = '<div class="text-muted">Pregunta por precios de flores en Chile y pide agregar ítems a tu cotización.</div>';

    const formatoCLP = new Intl.NumberFormat('es-CL', {
        style: 'currency',
        currency: 'CLP',
        maximumFractionDigits: 0
    });

    function limpiarNumero(valor) {
        if (typeof valor === 'number') return Math.round(valor);
        const limpio = String(valor || '0').replace(/[^0-9.-]/g, '');
        return parseInt(parseFloat(limpio), 10) || 0;
    }

    function escaparHTML(texto) {
        const div = document.createElement('div');
        div.textContent = texto || '';
        return div.innerHTML;
    }

    function renderCotizacion(items) {
        tbody.innerHTML = '';
        let neto = 0;

        if (!Array.isArray(items) || items.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">Sin ítems en la cotización</td></tr>';
            elNeto.textContent = formatoCLP.format(0);
            elIva.textContent = formatoCLP.format(0);
            elTotal.textContent = formatoCLP.format(0);
            return;
        }

        items.forEach((item) => {
            const cantidad = limpiarNumero(item.cantidad) || 1;
            const precioUnit = limpiarNumero(item.precio_unitario);
            const subtotal = cantidad * precioUnit;
            neto += subtotal;

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escaparHTML(item.producto)}</td>
                <td><small class="text-muted">${escaparHTML(item.fuente || 'Referencial')}</small></td>
                <td class="text-end">${cantidad}</td>
                <td class="text-end">${formatoCLP.format(precioUnit)}</td>
                <td class="text-end">${formatoCLP.format(subtotal)}</td>
            `;
            tbody.appendChild(tr);
        });

        const iva = Math.round(neto * 0.19);
        const total = neto + iva;

        elNeto.textContent = formatoCLP.format(neto);
        elIva.textContent = formatoCLP.format(iva);
        elTotal.textContent = formatoCLP.format(total);
    }
    function mostrarSpinnerBot() {
        const fila = document.createElement('div');
        fila.className = 'd-flex flex-column mb-3';
        fila.id = 'spinner-bot-fila';

        const burbuja = document.createElement('div');
        burbuja.className = 'msg-bot d-flex align-items-center gap-2';
        burbuja.innerHTML = `
        <div class="spinner-border spinner-border-sm text-success" role="status" aria-hidden="true"></div>
        <span>Consultando precios y preparando cotización...</span>
    `;

        fila.appendChild(burbuja);
        chatBox.appendChild(fila);
        chatBox.scrollTop = chatBox.scrollHeight;
        return fila;
    }

    function quitarSpinnerBot(filaSpinner) {
        if (filaSpinner && filaSpinner.parentNode) {
            filaSpinner.parentNode.removeChild(filaSpinner);
        }
    }




    function agregarMensaje(remitente, texto) {
        const div = document.createElement('div');
        const esUsuario = remitente.toLowerCase().includes('tú') || remitente.toLowerCase().includes('usuario');

        div.className = esUsuario
            ? 'msg-usuario mb-3'
            : 'msg-bot mb-3';

        const remitenteSeguro = escaparHTML(remitente);

        if (esUsuario) {
            const textoPlano = escaparHTML(texto).replace(/\n/g, '<br>');
            div.innerHTML = `<div class="small fw-semibold mb-1 opacity-75">${remitenteSeguro}</div><div>${textoPlano}</div>`;
        } else {
            // Escapamos caracteres HTML peligrosos antes de parsear el Markdown
            const textoSeguro = escaparHTML(texto);
            let cuerpoHtml = typeof marked !== 'undefined'
                ? marked.parse(textoSeguro, { breaks: true })
                : textoSeguro.replace(/\n/g, '<br>');

            cuerpoHtml = cuerpoHtml
                .replace(/<table>/g, '<div class="table-responsive"><table class="table table-sm mb-0">')
                .replace(/<\/table>/g, '</table></div>');

            div.innerHTML = `<div class="small fw-bold text-success mb-1">${remitenteSeguro}</div>${cuerpoHtml}`;
        }

        chatBox.appendChild(div);
        chatBox.scrollTop = chatBox.scrollHeight;
    }

    async function enviarMensaje() {
        const texto = input.value.trim();
        if (!texto) return;

        agregarMensaje('Tú', texto);
        input.value = '';
        btn.disabled = true;
        input.disabled = true;

        let filaSpinner = null;

        try {
            filaSpinner = mostrarSpinnerBot();

            const res = await fetch(urlEnviar, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRFToken': csrfToken
                },
                body: JSON.stringify({ mensaje: texto })
            });
            const data = await res.json();

            if (!res.ok || data.error) {
                agregarMensaje('Error', data.error || 'Error al procesar el mensaje.');
                return;
            }

            agregarMensaje('Asistente', data.respuesta);

            if (Array.isArray(data.cotizacion)) {
                renderCotizacion(data.cotizacion);
            }
        } catch (e) {
            agregarMensaje('Error', 'No se pudo conectar con el servidor.');
        } finally {
            quitarSpinnerBot(filaSpinner);
            btn.disabled = false;
            input.disabled = false;
            input.focus();
        }
    }
    function restaurarBienvenidaChat() {
        chatBox.innerHTML = `
        <div class="d-flex flex-column mb-3">
            <div class="msg-bot">
                <div class="small fw-bold text-success mb-1">Asistente</div>
                <div>Pregunta por precios de flores en Chile y pide agregar ítems a tu cotización.</div>
            </div>
        </div>
    `;
    }

    async function limpiarSesionChat() {
        btnLimpiar.disabled = true;

        try {
            const res = await fetch(urlLimpiar, {
                method: 'POST',
                headers: {
                    'X-CSRFToken': csrfToken
                }
            });
            const data = await res.json();

            if (!res.ok || !data.ok) {
                agregarMensaje('Error', data.error || 'No se pudo limpiar la cotización.');
                return;
            }

            chatBox.innerHTML = mensajeInicialChat;
            renderCotizacion(data.cotizacion || []);
        } catch (e) {
            agregarMensaje('Error', 'No se pudo conectar con el servidor al limpiar.');
        } finally {
            btnLimpiar.disabled = false;
            chatBox.innerHTML = '';
            restaurarBienvenidaChat();
        }
    }

    renderCotizacion(cotizacionInicial);

    btn.addEventListener('click', enviarMensaje);
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') enviarMensaje();
    });
    btnLimpiar.addEventListener('click', limpiarSesionChat);



    const botonesSugerencia = document.querySelectorAll('.btn-sugerencia');

    function setEstadoSugerencias(disabled) {
        botonesSugerencia.forEach((btnSug) => {
            btnSug.disabled = disabled;
        });
    }

    botonesSugerencia.forEach((btnSug) => {
        btnSug.addEventListener('click', async () => {
            const promptTexto = btnSug.dataset.prompt || btnSug.textContent.trim();
            if (!promptTexto || btn.disabled) return;

            input.value = promptTexto;
            setEstadoSugerencias(true);
            try {
                await enviarMensaje();
            } finally {
                setEstadoSugerencias(false);
            }
        });
    });
})();