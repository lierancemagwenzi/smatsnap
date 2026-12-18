'use strict';
// Google sign-in: google_sub is the stable Google account id (one account per Google account).
module.exports = {
    up: async (queryInterface, Sequelize) => {
        await queryInterface.addColumn('users', 'google_sub', { type: Sequelize.STRING(191), allowNull: true, after: 'apple_refresh_token' });
        await queryInterface.addIndex('users', ['google_sub'], { unique: true, name: 'users_google_sub_unique' });
    },
    down: async (queryInterface) => {
        await queryInterface.removeIndex('users', 'users_google_sub_unique');
        await queryInterface.removeColumn('users', 'google_sub');
    },
};
