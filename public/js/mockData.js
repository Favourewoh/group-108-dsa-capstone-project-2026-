export const events = [
  {
    id: 'evt-lagos-tech',
    title: 'Lagos Tech Meetup',
    city: 'Lagos',
    venue: 'Landmark Centre',
    date: '2026-12-05T17:00:00.000Z',
    startsAt: '2026-12-05T17:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'tier-lagos-regular', eventId: 'evt-lagos-tech', name: 'Regular', priceCents: 250000, capacity: 120, seatsLeft: 38 },
      { id: 'tier-lagos-vip', eventId: 'evt-lagos-tech', name: 'VIP', priceCents: 750000, capacity: 30, seatsLeft: 6 },
    ],
  },
  {
    id: 'evt-abuja-music',
    title: 'Abuja Music Night',
    city: 'Abuja',
    venue: 'Moso Arena',
    date: '2026-11-20T19:00:00.000Z',
    startsAt: '2026-11-20T19:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'tier-abuja-general', eventId: 'evt-abuja-music', name: 'General', priceCents: 500000, capacity: 200, seatsLeft: 84 },
      { id: 'tier-abuja-front', eventId: 'evt-abuja-music', name: 'Front Row', priceCents: 1500000, capacity: 20, seatsLeft: 0 },
    ],
  },
  {
    id: 'evt-ibadan-food',
    title: 'Ibadan Food Fair',
    city: 'Ibadan',
    venue: 'Mapo Hall Grounds',
    date: '2026-10-12T12:00:00.000Z',
    startsAt: '2026-10-12T12:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'tier-ibadan-entry', eventId: 'evt-ibadan-food', name: 'Entry', priceCents: 150000, capacity: 300, seatsLeft: 210 },
    ],
  },
  {
    id: 'evt-ph-design',
    title: 'Port Harcourt Design Day',
    city: 'Port Harcourt',
    venue: 'Garden City Hub',
    date: '2026-12-18T09:00:00.000Z',
    startsAt: '2026-12-18T09:00:00.000Z',
    status: 'published',
    tiers: [
      { id: 'tier-ph-standard', eventId: 'evt-ph-design', name: 'Standard', priceCents: 300000, capacity: 80, seatsLeft: 12 },
      { id: 'tier-ph-student', eventId: 'evt-ph-design', name: 'Student', priceCents: 100000, capacity: 50, seatsLeft: 0 },
    ],
  },
];
