declare namespace NodeJS {
  export interface ProcessEnv {
    DATABASE_URL?: string;
    DB_HOST: string;
    DB_PORT: string;
    DB_USERNAME: string;
    DB_PASSWORD: string;
    DB_DATABASE: string;
    DB_SYNCHRONIZE?: string;
    DB_POOL_MAX?: string;
    JWT_SECRET: string;
  }
}
