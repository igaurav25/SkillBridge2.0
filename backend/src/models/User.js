const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a name'],
      trim: true,
      maxlength: [60, 'Name cannot be more than 60 characters'],
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,})+$/,
        'Please provide a valid email address',
      ],
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false,
    },
    // Incremented after credential changes to revoke every previously issued JWT.
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Pending administrator email challenge values are never returned by normal queries.
    pendingAdminEmail: { type: String, select: false },
    adminEmailChangeOtpHash: { type: String, select: false },
    adminEmailChangeExpiresAt: { type: Date, select: false },
    adminEmailChangeAttempts: { type: Number, default: 0, select: false },
    role: {
      type: String,
      enum: ['student', 'recruiter', 'admin'],
      default: 'student',
    },
    // Only the single bootstrapped project owner may access the admin console.
    isSuperAdmin: {
      type: Boolean,
      default: false,
    },
    phone: {
      type: String,
      default: '',
    },
    avatar: {
      type: String,
      default: '',
    },
    isVerified: {
      type: Boolean,
      default: true, // simplified for instant demo usability
    },
    verificationToken: {
      type: String,
    },
    status: {
      type: String,
      enum: ['active', 'suspended'],
      default: 'active',
    },
    headline: {
      type: String,
      default: '',
    },
    companyName: {
      type: String,
      default: '',
    },
    notificationPreferences: {
      jobAlerts: { type: Boolean, default: true },
      interviewReminders: { type: Boolean, default: true },
      applicationUpdates: { type: Boolean, default: true },
      weeklyDigest: { type: Boolean, default: false },
    },
    themePreference: {
      type: String,
      enum: ['dark', 'light', 'system'],
      default: 'dark',
    },
    preferred3DMode: {
      type: String,
      enum: ['auto', 'force-3d', 'force-2d'],
      default: 'auto',
    },
    streak: {
      current: { type: Number, default: 1 },
      longest: { type: Number, default: 1 },
      lastActiveDate: { type: Date, default: Date.now },
    },
    resetPasswordToken: String,
    resetPasswordExpire: Date,
  },
  {
    timestamps: true,
  }
);

// Encrypt password using bcrypt before save
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Remove sensitive info on serialization
userSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.resetPasswordToken;
  delete obj.resetPasswordExpire;
  delete obj.verificationToken;
  delete obj.pendingAdminEmail;
  delete obj.adminEmailChangeOtpHash;
  delete obj.adminEmailChangeExpiresAt;
  delete obj.adminEmailChangeAttempts;
  delete obj.tokenVersion;
  return obj;
};

// MongoDB permits at most one document with isSuperAdmin=true.
userSchema.index(
  { isSuperAdmin: 1 },
  {
    unique: true,
    partialFilterExpression: { isSuperAdmin: true },
    name: 'unique_single_super_admin',
  }
);

userSchema.index({ role: 1 });
userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ status: 1, role: 1 });
userSchema.index({ createdAt: -1 });

module.exports = mongoose.model('User', userSchema);
