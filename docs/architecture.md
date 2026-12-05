# System Architecture

## Layers

```mermaid
flowchart TD
  Client[Client / Browser / HTTP Caller] --> HTTP[HTTP Layer: src/http/router.js, src/http/app.js]
  HTTP --> Services[Services Layer: src/services/*]
  Services --> Rules[Domain Rules: src/domain/*]
  Services --> Repos[Repositories / Data Access: src/repositories/*]
  Repos --> Store[(In-Memory Store / SQLite)]
```

- **HTTP Layer (`src/http`)**: It may parse requests, match routes, invoke services, serve static files from `public/`, and serialize consistent JSON responses or errors, and it may not contain business rules, state transitions, or direct data-store queries.
- **Services Layer (`src/services`)**: It may coordinate use cases, call domain rules, and read or write through repositories, and it may not bypass domain rules or leak raw server/stack internals to callers.
- **Domain Rules Layer (`src/domain`)**: It may enforce pure domain invariants, state transitions, IDs, queues, filtering, and sorting without I/O or HTTP concerns, and it may not call services, repositories, or `node:http`.
- **Repositories / Data Layer (`src/repositories`, store/DB)**: It may persist and retrieve domain records and enforce storage constraints, and it may not contain HTTP handling or call upward into services, routes, or clients.

## Data Model

```mermaid
erDiagram
  USERS {
    string id PK
    string name
    string email UK
    string role
    string createdAt
  }
  EVENTS {
    string id PK
    string organizerId FK
    string title
    string city
    string venue
    string date
    string status
  }
  TICKET_TIERS {
    string id PK
    string eventId FK
    string name
    int priceCents
    int capacity
    int seatsAvailable
  }
  BOOKINGS {
    string id PK
    string reference UK
    string eventId FK
    string tierId FK
    string userId FK
    int quantity
    int unitPriceCents
    int totalCents
    string status
    string createdAt
  }

  USERS ||--o{ EVENTS : organizes
  EVENTS ||--|{ TICKET_TIERS : has
  EVENTS ||--o{ BOOKINGS : receives
  TICKET_TIERS ||--o{ BOOKINGS : allocates
  USERS ||--o{ BOOKINGS : places
```

## Booking Life Cycle

```mermaid
stateDiagram-v2
  [*] --> pending : bookTickets
  pending --> paid : payment succeeded
  pending --> cancelled : cancelled / expired
  paid --> checked_in : staff QR scan
  paid --> refunded : refund issued
  paid --> cancelled : booking cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```