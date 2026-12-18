'use strict';
// Sign in with Apple: apple_sub is Apple's stable user id for this app (one account per Apple ID);
// apple_refresh_token is the encrypted Apple refresh token revoked when the account is deleted.
module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('users', 'apple_sub', { type: Sequelize.STRING(191), allowNull: true, after: 'email' });
        await queryInterface.addColumn('users', 'apple_refresh_token', { type: Sequelize.TEXT, allowNull: true, after: 'apple_sub' });
        await queryInterface.addIndex('users', ['apple_sub'], { unique: true, name: 'users_apple_sub_unique' });
    },
    down: async (queryInterface) => {
        await queryInterface.removeIndex('users', 'users_apple_sub_unique');
        await queryInterface.removeColumn('users', 'apple_refresh_token');
        await queryInterface.removeColumn('users', 'apple_sub');
    },
};
