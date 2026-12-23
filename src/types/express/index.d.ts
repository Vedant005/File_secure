// types defined for user and file as Express Request object does not include these properties
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
      };
      file?: Express.Multer.File;
    }
  }
}

export {};
