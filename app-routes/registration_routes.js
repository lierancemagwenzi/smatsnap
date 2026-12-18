'use strict';

module.exports = function (app) {
    const authMiddleWare = require('../middleware/authentication');
    const { authLimiter, emailLimiter } = require('../middleware/rate_limit');
    const registrationHandler = require('../handlers/RegistrationHandler');

    app.route('/api/registration/check-email')
        .post(authLimiter, registrationHandler.CheckEmail);
    app.route('/api/registration/payout-countries')
        .get(registrationHandler.PayoutCountries);
    app.route('/api/registration/payout-form')
        .get(registrationHandler.PayoutForm);
    app.route('/api/registration/register')
        .post(authLimiter, emailLimiter, registrationHandler.RegisterUser);

    app.route('/api/auth/login')
        .post(authLimiter, registrationHandler.LoginUser);
    // Sign in with Apple / Google: any role signs in; only clients sign up (create: true).
    app.route('/api/auth/apple')
        .post(authLimiter, registrationHandler.AppleSignIn);
    app.route('/api/auth/google')
        .post(authLimiter, registrationHandler.GoogleSignIn);
    app.route('/api/auth/verify-otp')
        .post(authLimiter, authMiddleWare.authenticateOtpToken, registrationHandler.VerifyOTP);
    app.route('/api/auth/resend-otp')
        .post(emailLimiter, authMiddleWare.authenticateOtpToken, registrationHandler.ResendOtp);

    app.route('/api/auth/forgot-password')
        .post(emailLimiter, registrationHandler.ForgotPassword);
    app.route('/api/auth/verify-reset-otp')
        .post(authLimiter, registrationHandler.VerifyResetOtp);
    app.route('/api/auth/reset-password')
        .post(authLimiter, authMiddleWare.authenticateResetToken, registrationHandler.ResetPassword);

    // No-account clients (find + buy photos without signing up)
    app.route('/api/guest/session')
        .post(authLimiter, registrationHandler.GuestSession);

    app.route('/api/auth/refresh-token')
        .post(authLimiter, registrationHandler.RefreshToken);
    app.route('/api/auth/logout')
        .post(authMiddleWare.authenticateToken, registrationHandler.Logout);
    app.route('/api/auth/get-account')
        .get(authMiddleWare.authenticateToken, registrationHandler.GetAccount);

    // Account deletion: in the app (signed in), or the public web page (email + code).
    app.route('/api/auth/account')
        .delete(authMiddleWare.authenticateToken, registrationHandler.DeleteAccount);
    app.route('/api/account-deletion/request')
        .post(emailLimiter, registrationHandler.RequestAccountDeletion);
    app.route('/api/account-deletion/verify')
        .post(authLimiter, registrationHandler.VerifyAccountDeletion);
    app.route('/api/account-deletion/confirm')
        .post(authLimiter, authMiddleWare.authenticateDeleteToken, registrationHandler.ConfirmAccountDeletion);
};
