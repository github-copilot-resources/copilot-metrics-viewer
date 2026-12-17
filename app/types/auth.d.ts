//https://github.com/atinux/nuxt-auth-utils?tab=readme-ov-file#session-management

declare module '#auth-utils' {
    interface User {
        login: string;
        name: string;
        avatarUrl: string;
        githubId?: number;
        email?: string;
    }

    // interface UserSession {
    //   }

    interface SecureSessionData {
        tokens: {
            access_token: string;
            expires_in?: number;
            refresh_token?: string;
            refresh_token_expires_in?: number;
        };
        expires_at?: string;
    }
}

export { }
