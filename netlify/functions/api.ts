import serverless from 'serverless-http';
import { createNewsApiApp } from '../../server/newsApp';

const app = createNewsApiApp();

export const handler = serverless(app);
