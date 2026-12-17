export const plan = {
  title: "Chicago - Norridge to O'Hare",
  profile: {
    days: 3,
    start: '2027-01-14',
    travelers: 2,
    budget: 'Flexible',
    hotel: 'Already arranged',
    interests: ['Art & museums'],
    walking: 'Flexible',
    transport: 'Public transit',
    routeBy: 'fastest',
    pace: 'Balanced',
    notes:
      'CTA demo for two. Try a transfer at Harlem on day 1, ride back on day 2, then compare priorities on day 3. Check service and entrances before leaving.',
    timing: { start: 540, end: 1260, buffer: 15, flex: 15 },
  },
  stays: [],
  days: {
    1: {
      stops: [
        { id: 'way/1566949140', time: 600, duration: 60 },
        { id: 'station/40890', time: 750, duration: 15 },
      ],
    },
    2: {
      stops: [
        { id: 'station/40890', time: 645, duration: 15 },
        { id: 'way/1566949140', time: 750, duration: 90 },
      ],
    },
    3: {
      stops: [
        { id: 'node/353790529', time: 620, duration: 40 },
        { id: 'node/153480529', time: 750, duration: 90 },
      ],
    },
  },
}
