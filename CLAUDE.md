# Kairos

Librería de calendario de eventos en JavaScript. El repositorio está empezando: todavía no hay código, dependencias ni comandos de build o pruebas. Cuando existan, documéntalos aquí.

## Mis reglas

<!-- Ian: escribe aquí tus reglas, una por línea. Tienen prioridad sobre el resto de este archivo. -->

## Flujo de trabajo

| Rol | Modelo | Qué hace |
| --- | --- | --- |
| Agente principal | Opus | Planea, delega, revisa y lleva la tarea hasta el final |
| `lector` | Haiku | Lee el proyecto y sus archivos, sin modificar nada |
| `implementador` | Sonnet | Escribe y modifica código según el plan |

Para el agente principal:

1. Pide a `lector` el contexto que necesites del proyecto.
2. Define el plan: objetivo, archivos afectados y criterio de terminado.
3. Pasa a `implementador` el plan completo. No ve esta conversación, así que incluye todo lo que necesite.
4. Revisa el diff y comprueba el resultado. Si algo falla, devuélvelo a `implementador` con el error concreto.
5. Encárgate tú de los commits y del resumen final.

Los cambios triviales, como corregir una errata, puedes hacerlos directamente sin delegar.

Si eres `lector` o `implementador`, sigue las instrucciones de tu propio agente y no este flujo.
