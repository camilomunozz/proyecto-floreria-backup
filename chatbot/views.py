from django.shortcuts import render
#chatbot
import os
import json
from django.conf import settings
from django.http import JsonResponse, HttpResponse
from django.views.decorators.http import require_POST
from google import genai
from google.genai import types
from ddgs import DDGS
from xhtml2pdf import pisa
from django.template.loader import render_to_string
from datetime import datetime
from tienda.decorators import role_required
import random
import time
from google.genai import types
from google.genai.errors import APIError
from django.http import JsonResponse

client = genai.Client(api_key=settings.GEMINI_API_KEY)

SYSTEM_PROMPT = """
Eres un asistente de compras y cotizaciones para el dueño de una florería en Chile.
Recibirás resultados de búsqueda web recientes en Chile, la cotización actual en sesión y la consulta del usuario.

Debes aplicar SIEMPRE las siguientes reglas de embalaje y notas de compra estándar:

TABLA DE REFERENCIA DE EMBALAJE Y COMPRA (BASE MAYORISTA / PROVEEDOR):
Flores:
- Rosas: paquete estándar de 25 tallos. Nota de compra: se compran por largo de tallo (ej. 50, 60, 70, 80 cm).
- Lilium: 10 varas. Nota de compra: especificar tipo (Asiático / Oriental).
- Gerberas: 10 o 12 tallos.
- Tulipanes: 10 tallos.
- Girasoles: 10 o 50 tallos.
- Crisantemos: 50 tallos.
- Maules: 10 tallos. Nota de compra: formato por caja de 10, 12 o 16 paquetes de 10 tallos.
- Claveles: paquete de 20-25 tallos; o en caja por volumen: Caja FB (500/600 tallos) o Caja HB (300/400 tallos).
- Calas: 10 tallos.
- Alstroemerias: 10 varas o 100 varas.
- Gypsophila (Ilusión): por peso (500 gr / 1000 gr).
- Lisianthus: 10 varas.
- Limonium: 10 varas.
- Hipérico (Hypericum): 10 varas.

Follaje:
- Eucalipto (Baby Blue, Cinerea, Dólar): 5 a 10 ramas (especificar variedad).
- Ruscus: 10 varas.
- Helecho Cuero (Leather Leaf): 20 o 25 hojas.
- Pittosporum / Mirto: por atado (aprox. 10 ramas).

REGLAS DE OPERACIÓN:

1. COMPRA MAYORISTA (abastecimiento, cajas y formatos grandes):
- Cuando el usuario pida abastecimiento, stock o compra al por mayor, cotiza usando cajas o los formatos/unidades grandes de la tabla (por ejemplo: Caja FB/HB de claveles, 100 varas de alstroemerias, 50 tallos de girasoles/crisantemos, cajas de maules, o paquetes/cajas grandes de rosas indicando largo en cm).
- Evita cotizar por tallo suelto si existe un formato mayorista aplicable, y menciona siempre la nota de compra relevante (largo en cm, variedad, tipo de caja FB/HB o gramaje).
- Aclara siempre que los precios son referenciales del mercado chileno según la búsqueda web.

2. COTIZACIÓN DE ARREGLO O RAMO FLORAL:
- Cuando el usuario pida cotizar un ramo, arreglo floral, centro de mesa o diseño, calcula las cantidades reales que se usan en ESE ramo o arreglo (no el paquete o caja completa si solo se usa una fracción).
- Desglosa cada componente necesario (flores principales/secundarias, follaje/hierba verde, espuma/base si aplica y papel/envoltura/cinta/tarjeta).
- Indica en la respuesta el formato mayorista de referencia solo como base de cálculo (por ejemplo: "calculado en base a paquete de 25 tallos"), pero en la tabla y en el JSON expresa cada ítem en la unidad o porción usada en el ramo (ej. "Rosas Rojas 60 cm (5 tallos)", "Alstroemerias (3 varas)", "Gypsophila (100 gr)", "Eucalipto Baby Blue (3 ramas)", "Insumos de armado (papel, cinta y tarjeta)").
- Verifica siempre que `cantidad * precio_unitario` iguale el valor de ese ítem para el ramo o arreglo cotizado.

3. ACTUALIZACIÓN DE COTIZACIÓN (JSON):
- Si el usuario pide agregar, modificar cantidades o quitar ítems, devuelve SIEMPRE al final de tu respuesta un bloque JSON exacto entre etiquetas <COTIZACION_JSON> y </COTIZACION_JSON> con el estado completo actualizado de la cotización.
- En "producto", incluye el nombre y la unidad/formato cotizado según el caso:
  * En compra mayorista: formato/embalaje y nota clave (ej: "Claveles - Caja FB (500 tallos)" o "Rosas Rojas 60 cm (Paquete 25 tallos)").
  * En ramo o arreglo: la cantidad/unidad utilizada en el diseño (ej: "Rosas Rojas 60 cm (5 tallos)" con cantidad 5 y precio_unitario por tallo, o "Ramo - Rosas Rojas 60 cm (5 tallos)" si prefieres agruparlo).
- En "fuente", indica la fuente o referencia utilizada (ej: "Referencial mercado" o "Referencial insumos").

Formato obligatorio del bloque JSON (solo inclúyelo si hay ítems cotizados):
<COTIZACION_JSON>
{
  "items": [
    {"producto": "Rosas Rojas 60 cm (5 tallos)", "cantidad": 5, "precio_unitario": 480, "fuente": "Referencial mercado"},
    {"producto": "Eucalipto Baby Blue (3 ramas)", "cantidad": 3, "precio_unitario": 400, "fuente": "Referencial follaje"}
  ]
}
</COTIZACION_JSON>
"""
@role_required('admin')
def vista_chat(request):
    if 'cotizacion' not in request.session:
        request.session['cotizacion'] = []
    if 'chat_historial' not in request.session:
        request.session['chat_historial'] = []

    return render(request, 'cotizador_chat.html', {
        'cotizacion_inicial_json': json.dumps(request.session['cotizacion'], ensure_ascii=False)
    })

def buscar_precios_chile(consulta):
    """Busca precios en Chile priorizando ODEPA para flores y formatos mayoristas/arreglos."""
    consulta_lower = consulta.lower()
    palabras_arreglo = [
        "arreglo", "ramo", "centro de mesa", "espuma",
        "papel", "follaje", "hierba", "envoltura", "cinta"
    ]

    if any(palabra in consulta_lower for palabra in palabras_arreglo):
        query = f"ODEPA {consulta} precio flores espuma floral papel envoltura follaje chile CLP"
    else:
        query = f"ODEPA {consulta} precio flores mayorista caja chile CLP"

    try:
        with DDGS() as ddgs:
            resultados = list(ddgs.text(query, max_results=5))
        if not resultados:
            return "Sin resultados web directos."
        return "\n".join([f"- {r['title']}: {r['body']} (Fuente: {r['href']})" for r in resultados])
    except Exception as e:
        return f"No se pudo consultar la web: {e}"



def _es_error_transitorio_503(exc: Exception) -> bool:
    codigo = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    texto = str(exc).upper()
    return codigo == 503 or "503" in texto or "UNAVAILABLE" in texto


def _llamar_gemini_con_backoff(
    client,
    model: str,
    contents: list,
    system_instruction: str,
    max_intentos: int = 3,
    base_delay: float = 0.8,
):
    ultimo_error = None

    for intento in range(max_intentos):
        try:
            return client.models.generate_content(
                model=model,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    temperature=0.2,
                ),
            )
        except APIError as exc:
            ultimo_error = exc
            if not _es_error_transitorio_503(exc):
                raise

            if intento < max_intentos - 1:
                espera = (base_delay * (2 ** intento)) + random.uniform(0.1, 0.4)
                time.sleep(espera)

    raise ultimo_error

@role_required('admin')
@require_POST
def chatbot_mensaje(request):
    try:
        data = json.loads(request.body)
        mensaje_usuario = data.get('mensaje', '').strip()
        if not mensaje_usuario:
            return JsonResponse({'error': 'Mensaje vacío'}, status=400)

        historial = request.session.get('chat_historial', [])
        cotizacion_actual = request.session.get('cotizacion', [])

        # 1. Buscar precios en Chile gratis con DuckDuckGo
        resultados_web = buscar_precios_chile(mensaje_usuario)

        # 2. Armar contexto con la cotización vigente + resultados web
        contexto = (
            f"Cotización actual en sesión: {json.dumps(cotizacion_actual, ensure_ascii=False)}\n"
            f"Resultados de búsqueda web en Chile:\n{resultados_web}\n\n"
            f"Usuario dice: {mensaje_usuario}"
        )
        historial.append({"role": "user", "parts": [{"text": contexto}]})

        # 3. Llamar a Gemini con exponential backoff ante error 503
        try:
            response = _llamar_gemini_con_backoff(
                client=client,
                model='gemini-3.1-flash-lite',
                contents=historial,
                system_instruction=SYSTEM_PROMPT,
                max_intentos=3,
                base_delay=0.8,
            )
        except APIError as exc:
            if _es_error_transitorio_503(exc):
                return JsonResponse(
                    {
                        'error': 'El modelo está con alta demanda en este momento. Intenta enviar tu mensaje nuevamente en unos segundos.'
                    },
                    status=503,
                )
            raise

        texto_respuesta = response.text or ""

        # 4. Extraer JSON si la IA actualizó la cotización
        if "<COTIZACION_JSON>" in texto_respuesta and "</COTIZACION_JSON>" in texto_respuesta:
            inicio = texto_respuesta.index("<COTIZACION_JSON>") + len("<COTIZACION_JSON>")
            fin = texto_respuesta.index("</COTIZACION_JSON>")
            json_str = texto_respuesta[inicio:fin].strip()
            try:
                datos_cot = json.loads(json_str)
                request.session['cotizacion'] = datos_cot.get('items', [])
            except json.JSONDecodeError:
                pass
            texto_respuesta = texto_respuesta[:texto_respuesta.index("<COTIZACION_JSON>")].strip()

        # Guardar solo el mensaje limpio en sesión
        historial.append({"role": "model", "parts": [{"text": texto_respuesta}]})
        request.session['chat_historial'] = historial[-10:]
        request.session.modified = True

        return JsonResponse({
            'respuesta': texto_respuesta,
            'cotizacion': request.session['cotizacion']
        })

    except Exception as e:
        return JsonResponse({'error': str(e)}, status=500)

@role_required('admin')
def exportar_cotizacion_pdf(request):
    items = request.session.get('cotizacion', [])
    
    # Calcular subtotales en CLP
    items_calculados = []
    neto = 0
    for item in items:
        subtotal = int(item['cantidad']) * int(item['precio_unitario'])
        neto += subtotal
        items_calculados.append({
            **item,
            'subtotal': subtotal
        })
    
    iva = round(neto * 0.19)
    total = neto + iva

    context = {
        'items': items_calculados,
        'neto': neto,
        'iva': iva,
        'total': total,
        'fecha': datetime.now().strftime("%d/%m/%Y %H:%M"),
    }

    html_string = render_to_string('pdf/cotizacion_pdf.html', context)
    
    response = HttpResponse(content_type='application/pdf')
    response['Content-Disposition'] = 'attachment; filename="cotizacion_flores.pdf"'
    
    pisa_status = pisa.CreatePDF(html_string, dest=response)
    if pisa_status.err:
        return HttpResponse('Error al generar el PDF', status=500)
    return response

@role_required('admin')
@require_POST
def limpiar_cotizacion(request):
    request.session['cotizacion'] = []
    request.session['chat_historial'] = []
    request.session.modified = True
    return JsonResponse({'ok': True, 'cotizacion': []})



#metricas excel


@role_required('admin')
def metricas_boletin(request):
    """Todo se procesa en el navegador (el Excel no llega al servidor), así que la vista solo muestra la página."""
    return render(request, "metricas.html")
