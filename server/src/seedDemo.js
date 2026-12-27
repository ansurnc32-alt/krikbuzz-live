import mongoose from 'mongoose';
import Match from './models/Match.js';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is not configured');

await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000, family: 4 });
try {
  await Match.updateOne({ _id: 'demo' }, {
    $setOnInsert: {
      teams: [
        { name: 'Harbor Hawks', shortName: 'HH' },
        { name: 'Valley Vipers', shortName: 'VV' },
      ],
      status: 'scheduled',
      innings: [],
      score: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0,
    },
  }, { upsert: true });
  console.log('Demo match is ready');
} finally {
  await mongoose.disconnect();
}
