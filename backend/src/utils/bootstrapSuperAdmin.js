require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');

const hasStrongPassword = (password) =>
  typeof password === 'string' &&
  password.length >= 12 &&
  /[0-9]/.test(password) &&
  /[A-Z]/.test(password) &&
  /\\d/.test(password) &&
  /[^A-Za-z0-9]/.test(password);

const bootstrapSuperAdmin = async () => {
  const uri = process.env.MONGODB_URI;
  const email = String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const name = String(process.env.SUPER_ADMIN_NAME || '').trim();
  const password = process.env.SUPER_ADMIN_PASSWORD || '';

  if (!uri) throw new Error('MONGODB_URI is required. Bootstrap refuses to use an in-memory database.');
  if (!email || !name || !hasStrongPassword(password)) {
    throw new Error('Set SUPER_ADMIN_NAME, SUPER_ADMIN_EMAIL and a strong SUPER_ADMIN_PASSWORD (12+ chars, upper/lowercase, number, special character).');
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

  const currentOwnerCount = await User.countDocuments({ isSuperAdmin: true });
  if (currentOwnerCount > 1) {
    throw new Error('More than one Super Admin record already exists. Resolve the duplicate owner records manually before bootstrapping.');
  }

  // Ensure the single-owner invariant also exists as a MongoDB unique partial index.
  await User.collection.createIndex(
    { isSuperAdmin: 1 },
    {
      unique: true,
      partialFilterExpression: { isSuperAdmin: true },
      name: 'unique_single_super_admin',
    }
  );

  const existingOwner = await User.findOne({ isSuperAdmin: true }).select('_id email');
  const targetByEmail = await User.findOne({ email }).select('+password');

  if (existingOwner && (!targetByEmail || !existingOwner._id.equals(targetByEmail._id))) {
    throw new Error('A Super Admin is already registered. This bootstrap command will not replace the existing owner.');
  }

  let owner = targetByEmail;
  if (owner && owner.role !== 'admin' && existingOwner) {
    throw new Error('The configured owner email does not match the existing Super Admin.');
  }

  if (!owner) {
    owner = new User({ email, name, password, role: 'admin', isSuperAdmin: true, isVerified: true, status: 'active' });
  } else {
    owner.name = name;
    owner.email = email;
    owner.password = password;
    owner.role = 'admin';
    owner.isSuperAdmin = true;
    owner.isVerified = true;
    owner.status = 'active';
    owner.tokenVersion = (owner.tokenVersion || 0) + 1;
  }

  await owner.save();
  await User.updateMany({ _id: { $ne: owner._id }, isSuperAdmin: true }, { $set: { isSuperAdmin: false } });

  console.log(`Super Admin is ready: ${owner.email}`);
  console.log('Keep SUPER_ADMIN_PASSWORD outside source control. Change profile credentials from Admin → Settings.');
};

bootstrapSuperAdmin()
  .catch((error) => {
    console.error('Super Admin bootstrap failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
