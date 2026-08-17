import 'dotenv/config';

import app from './app';
import createDatabaseConnection from './database/createConnection';

const initializeApp = async (): Promise<void> => {
  try {
    await createDatabaseConnection();
  } catch (error) {
    console.log(error);
  }
  app.listen(process.env.PORT || 3000);
};

initializeApp();
