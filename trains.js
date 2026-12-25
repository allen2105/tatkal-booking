// Sample stations, trains, coaches and fares. Not a real timetable.
const STATIONS = {
  NDLS: 'New Delhi',
  MMCT: 'Mumbai Central',
  HWH: 'Howrah (Kolkata)',
  MAS: 'Chennai Central',
  SBC: 'KSR Bengaluru',
  SC: 'Secunderabad',
  PUNE: 'Pune',
  JP: 'Jaipur',
  BSB: 'Varanasi',
  TVC: 'Thiruvananthapuram',
};

const QUOTAS = { GN: 'General', TQ: 'Tatkal' };

// The berth types repeat along each coach. Each quota has its own coaches.
const SLEEPER_BERTHS = ['Lower', 'Middle', 'Upper', 'Lower', 'Middle', 'Upper', 'Side Lower', 'Side Upper'];
const CLASSES = {
  SL: {
    name: 'Sleeper', farePerKm: 0.5, berths: SLEEPER_BERTHS,
    coaches: { GN: [['S1', 72], ['S2', 72]], TQ: [['S3', 50]] },
  },
  '3A': {
    name: 'AC 3 Tier', farePerKm: 1.35, berths: SLEEPER_BERTHS,
    coaches: { GN: [['B1', 64], ['B2', 64]], TQ: [['B3', 50]] },
  },
  '2A': {
    name: 'AC 2 Tier', farePerKm: 1.9,
    berths: ['Lower', 'Upper', 'Lower', 'Upper', 'Side Lower', 'Side Upper'],
    coaches: { GN: [['A1', 48]], TQ: [['A2', 6]] },
  },
  '1A': {
    name: 'AC First Class', farePerKm: 3.2, berths: ['Lower', 'Upper'],
    coaches: { GN: [['H1', 24]], TQ: [] },
  },
  CC: {
    name: 'AC Chair Car', farePerKm: 1.2,
    berths: ['Window', 'Middle', 'Aisle', 'Aisle', 'Window'],
    coaches: { GN: [['C1', 70], ['C2', 70]], TQ: [['C3', 50]] },
  },
  EC: {
    name: 'Executive Chair Car', farePerKm: 2.4,
    berths: ['Window', 'Aisle', 'Aisle', 'Window'],
    coaches: { GN: [['E1', 48]], TQ: [['E2', 6]] },
  },
};

const PREMIUM = ['3A', '2A', '1A'];
const NIGHT = ['SL', '3A', '2A', '1A'];
const EXPRESS = ['SL', '3A', '2A'];
const DAY = ['CC', 'EC'];

// number, name, from, to, departure, minutes, km, classes
const TRAINS = [
  ['12951', 'Mumbai Rajdhani Express', 'NDLS', 'MMCT', '16:55', 940, 1386, PREMIUM],
  ['12953', 'Paschim Superfast Express', 'NDLS', 'MMCT', '21:30', 1125, 1386, NIGHT],
  ['12952', 'New Delhi Rajdhani Express', 'MMCT', 'NDLS', '17:00', 935, 1386, PREMIUM],
  ['12954', 'Paschim Superfast Express', 'MMCT', 'NDLS', '22:10', 1130, 1386, NIGHT],
  ['12301', 'Howrah Rajdhani Express', 'NDLS', 'HWH', '16:50', 1025, 1450, PREMIUM],
  ['12303', 'Poorva Superfast Express', 'NDLS', 'HWH', '17:40', 1370, 1450, NIGHT],
  ['12302', 'New Delhi Rajdhani Express', 'HWH', 'NDLS', '16:50', 1035, 1450, PREMIUM],
  ['12304', 'Poorva Superfast Express', 'HWH', 'NDLS', '20:05', 1395, 1450, NIGHT],
  ['20607', 'Bengaluru Vande Express', 'MAS', 'SBC', '05:50', 265, 362, DAY],
  ['12657', 'Bengaluru Night Mail', 'MAS', 'SBC', '22:50', 350, 362, NIGHT],
  ['20608', 'Chennai Vande Express', 'SBC', 'MAS', '16:35', 260, 362, DAY],
  ['12658', 'Chennai Night Mail', 'SBC', 'MAS', '22:40', 355, 362, NIGHT],
  ['22435', 'Varanasi Vande Express', 'NDLS', 'BSB', '06:00', 480, 759, DAY],
  ['12559', 'Shiv Ganga Express', 'NDLS', 'BSB', '20:05', 605, 759, NIGHT],
  ['22436', 'New Delhi Vande Express', 'BSB', 'NDLS', '15:00', 480, 759, DAY],
  ['12560', 'Shiv Ganga Express', 'BSB', 'NDLS', '22:15', 595, 759, NIGHT],
  ['12015', 'Pink City Shatabdi', 'NDLS', 'JP', '06:10', 275, 309, DAY],
  ['12413', 'Jaipur Superfast Express', 'NDLS', 'JP', '19:35', 315, 309, EXPRESS],
  ['12016', 'New Delhi Shatabdi', 'JP', 'NDLS', '17:50', 280, 309, DAY],
  ['12414', 'New Delhi Superfast Express', 'JP', 'NDLS', '23:15', 320, 309, EXPRESS],
  ['12025', 'Deccan Shatabdi', 'PUNE', 'SC', '06:00', 500, 595, DAY],
  ['17031', 'Hussain Sagar Express', 'PUNE', 'SC', '20:55', 690, 595, NIGHT],
  ['12026', 'Pune Shatabdi', 'SC', 'PUNE', '14:45', 510, 595, DAY],
  ['17032', 'Hussain Sagar Express', 'SC', 'PUNE', '21:10', 700, 595, NIGHT],
  ['12695', 'Malabar Superfast Express', 'MAS', 'TVC', '15:20', 990, 918, NIGHT],
  ['12623', 'Trivandrum Mail', 'MAS', 'TVC', '19:30', 965, 918, NIGHT],
  ['12696', 'Malabar Superfast Express', 'TVC', 'MAS', '17:15', 1000, 918, NIGHT],
  ['12624', 'Chennai Mail', 'TVC', 'MAS', '15:00', 970, 918, NIGHT],
].map(([number, name, from, to, departure, minutes, km, classes]) => {
  const [hour, minute] = departure.split(':').map(Number);
  const arrivesAt = hour * 60 + minute + minutes;
  const pad = (value) => String(value).padStart(2, '0');
  return {
    number, name, from, to, departure, minutes, km, classes,
    arrival: `${pad(Math.floor(arrivesAt / 60) % 24)}:${pad(arrivesAt % 60)}`,
    arrivalDayOffset: Math.floor(arrivesAt / 1440),
  };
});

// Fare per passenger in rupees, rounded to the nearest 5.
function getFare(train, classCode, quota) {
  const tatkalRate = quota === 'TQ' ? 1.3 : 1;
  return Math.max(100, Math.round((train.km * CLASSES[classCode].farePerKm * tatkalRate) / 5) * 5);
}

module.exports = { STATIONS, QUOTAS, CLASSES, TRAINS, getFare };
