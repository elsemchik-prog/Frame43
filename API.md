# API.md

# Frame43 — Internal API Specification

Version: 1.0

Status: Approved

---

# Назначение

Данный документ описывает внутренний контракт взаимодействия между браузерным расширением и облачной платформой Frame43.

Это **логический API**, а не описание конкретной реализации (REST, WebSocket, gRPC и т.д.).

Транспорт может быть изменён без изменения контрактов.

---

# Основной принцип

Клиент не знает,

как работает AI.

Сервер не знает,

как работает Renderer.

Обе стороны взаимодействуют исключительно через формализованные структуры данных.

---

# Архитектура взаимодействия

```text
Extension
      │
      ▼
Cloud Client
      │
      ▼
Gateway
      │
      ▼
AI Platform
      │
      ▼
Response Builder
      │
      ▼
Extension
```

---

# API Version

Каждый запрос содержит:

```text
Protocol Version
```

Несовместимые версии

не должны использовать один и тот же протокол.

---

# Session Lifecycle

Полный цикл:

```text
Create Session

↓

Send Frames

↓

Receive Decisions

↓

Send Feedback

↓

Close Session
```

---

# Create Session

Создаёт новую AI-сессию.

Передаваемые параметры:

```text
Session ID

Extension Version

Protocol Version

Browser

Model Channel

Video Metadata
```

---

# Session Response

Сервер возвращает:

```text
Accepted

Session Token

Selected Model

Capabilities

Server Version
```

---

# Frame Package

Каждый пакет анализа содержит:

```text
Timestamp

Frame

Resolution

Playback Time

Playback Speed

Video State
```

Frame представляет собой уже подготовленное изображение,

достаточное для анализа.

---

# Video State

Video State может принимать значения:

```text
Playing

Paused

Seeking

Buffering

Ended
```

Это позволяет серверу

правильно интерпретировать входящие данные.

---

# Analysis Request

Запрос анализа содержит:

```text
Session Token

Frame Package

Current Camera Position

Previous Decision

Client Timing
```

---

# Analysis Response

Главный ответ системы.

Возвращает:

```text
Decision ID

Target X

Animation Profile

Confidence

Processing Time

Model Version
```

Renderer использует только эти данные.

---

# Decision ID

Каждое композиционное решение

получает уникальный идентификатор.

Он используется:

- в диагностике;
- при отправке жалоб;
- для анализа ошибок.

---

# Confidence

Значение:

```text
0.0 — 1.0
```

Используется клиентом

для определения уровня доверия к решению.

---

# Animation Profile

В первой версии

используется единый профиль движения.

Однако API уже предусматривает

возможность будущего расширения.

---

# Heartbeat

При длительном просмотре

клиент периодически отправляет

служебный пакет,

подтверждающий активность сессии.

Если Heartbeat отсутствует,

сессия автоматически завершается.

---

# Feedback Request

Используется при отправке жалобы.

Может содержать:

```text
Decision ID

Timestamp

Manual Correction

Optional Diagnostics

Optional Clip Reference
```

Передача дополнительных данных

возможна только после согласия пользователя.

---

# Feedback Response

Сервер подтверждает получение:

```text
Accepted

Feedback ID
```

---

# Beta Selection

При создании новой сессии

клиент сообщает:

```text
Stable

или

Beta
```

Окончательный выбор модели

остаётся за сервером.

---

# Cache Negotiation

Клиент может сообщить:

```text
Cached Segment

Cache Version
```

Сервер принимает решение,

использовать ли локальные результаты

или выполнить новый анализ.

---

# Error Response

Все ошибки должны иметь единый формат.

Например:

```text
Error Type

Recoverable

Suggested Action

Retry Delay
```

---

# Категории ошибок

```text
Network

Protocol

Authentication

Model

Compatibility

Internal
```

---

# Retry Policy

Клиент не должен бесконечно повторять запросы.

Используется ограниченное число попыток

с увеличивающимся интервалом ожидания.

---

# Time Synchronization

Все временные значения

используют единый формат.

Это необходимо

для корректной работы Motion Prediction

и Cache System.

---

# Security

Каждая сессия использует

временный Session Token.

После завершения просмотра

токен становится недействительным.

---

# Compression

Передача кадров

может использовать сжатие.

Формат сжатия

не является частью API-контракта.

---

# Compatibility

API должен быть обратно совместим,

если изменяются только необязательные поля.

Удаление обязательных полей

требует увеличения Protocol Version.

---

# Future Extensions

Контракт должен позволять

добавлять новые возможности,

например:

- дополнительные режимы анализа;
- новые модели;
- новые источники видео;
- дополнительные диагностические данные.

Без нарушения существующих клиентов.

---

# Основной принцип API

API существует для передачи решений,

а не внутренней логики.

Клиент должен получать только то,

что необходимо для отображения результата.

Все детали работы искусственного интеллекта

остаются полностью внутри облачной платформы.