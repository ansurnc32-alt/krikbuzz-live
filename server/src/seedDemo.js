import mongoose from 'mongoose';
import Match from './models/Match.js';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is not configured');

const hhPlayers = [
  { name: 'Ari Cole', role: 'Batter', imageUrl: '/arena/ari-cole.png', team: 'Harbor Hawks', isCaptain: true, isKeeper: false },
  { name: 'Mika Ross', role: 'Batter', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Samir Rao', role: 'Wicketkeeper', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: true },
  { name: 'Finn Vale', role: 'Batter', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Dev Patel', role: 'All-rounder', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Tariq Malik', role: 'All-rounder', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Noah Reid', role: 'All-rounder', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Kieran Shaw', role: 'Bowler', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Rohan Nair', role: 'Bowler', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Ethan Cruz', role: 'Bowler', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
  { name: 'Vikram Sen', role: 'Bowler', imageUrl: '', team: 'Harbor Hawks', isCaptain: false, isKeeper: false },
];

const vvPlayers = [
  { name: 'Nia Hart', role: 'Bowler', imageUrl: '/arena/nia-hart.png', team: 'Valley Vipers', isCaptain: true, isKeeper: false },
  { name: 'Maya Lin', role: 'Batter', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Zara Khan', role: 'Wicketkeeper', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: true },
  { name: 'Chloe Vance', role: 'Batter', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Elena Roy', role: 'Batter', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Priya Iyer', role: 'All-rounder', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Tessa Cole', role: 'All-rounder', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Owen Pike', role: 'Bowler', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Jules Reed', role: 'Bowler', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Sana Mir', role: 'Bowler', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
  { name: 'Hana Sato', role: 'Bowler', imageUrl: '', team: 'Valley Vipers', isCaptain: false, isKeeper: false },
];

await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, family: 4 });
try {
  await Match.updateOne({ _id: 'demo' }, {
    $setOnInsert: {
      teams: [
        { name: 'Harbor Hawks', shortName: 'HH', logoUrl: '/arena/harbor-hawks.png', playingXI: hhPlayers },
        { name: 'Valley Vipers', shortName: 'VV', logoUrl: '/arena/valley-vipers.png', playingXI: vvPlayers },
      ],
      status: 'scheduled',
      currentBatter: 'Ari Cole',
      currentBowler: 'Nia Hart',
      innings: [],
      score: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0,
    },
  }, { upsert: true });
  await Match.updateOne(
    { _id: 'demo' },
    {
      $set: {
        'teams.0.logoUrl': '/arena/harbor-hawks.png',
        'teams.0.playingXI': hhPlayers,
        'teams.1.logoUrl': '/arena/valley-vipers.png',
        'teams.1.playingXI': vvPlayers,
        currentBatter: 'Ari Cole',
        currentBowler: 'Nia Hart',
      },
    },
  );
  console.log('Demo match is ready');
} finally {
  await mongoose.disconnect();
}
