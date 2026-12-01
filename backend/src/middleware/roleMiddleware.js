const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required for this action.',
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: User role '${req.user.role}' is not authorized to access this resource.`,
      });
    }

    next();
  };
};

const authorizeSuperAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin' || req.user.isSuperAdmin !== true) {
    return res.status(403).json({
      success: false,
      message: 'Only the registered SkillBridge Super Admin can access this resource.',
    });
  }
  next();
};

module.exports = { authorize, authorizeSuperAdmin };
