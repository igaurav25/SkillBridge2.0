const mongoose = require('mongoose');

let mongodInstance = null;

const startMemoryDatabase = async () => {
  const { MongoMemoryServer } = require('mongodb-memory-server');
  mongodInstance = await MongoMemoryServer.create();
  const memoryUri = mongodInstance.getUri();
  const conn = await mongoose.connect(memoryUri);
  console.log('In-memory MongoDB started for non-production development.');
  return conn;
};

const connectDB = async () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const preferMemory = process.env.USE_MEMORY_DB === 'true';
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/skillbridge';

  if (isProduction && preferMemory) {
    throw new Error('FATAL CONFIGURATION ERROR: USE_MEMORY_DB=true is not permitted in production.');
  }

  if (preferMemory) {
    if (isProduction) {
      throw new Error('In-memory MongoDB is disabled in production.');
    }
    return startMemoryDatabase();
  }

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: isProduction ? 10000 : 2500,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    // Never print a MongoDB URI: production URIs commonly contain credentials.
    if (isProduction) {
      throw new Error(`FATAL DATABASE ERROR: Persistent MongoDB connection failed. Startup aborted; no ephemeral fallback will be used. ${err.message}`);
    }

    console.warn(`Could not connect to persistent MongoDB: ${err.message}`);
    console.warn('Starting in-memory MongoDB for local development only.');
    return startMemoryDatabase();
  }
};

const disconnectDB = async () => {
  await mongoose.disconnect();
  if (mongodInstance) {
    await mongodInstance.stop();
    mongodInstance = null;
  }
};

module.exports = { connectDB, disconnectDB };
