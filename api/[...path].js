/**
 * Единая serverless-функция для всех API-маршрутов.
 * На Vercel остаётся этот файл. На SpaceWeb запросы принимает server.js.
 */
import { handleApi } from "../server/router.js";

export const config = {
  api: { bodyParser: false },
};

export default function handler(req, res) {
  return handleApi(req, res);
}
