import type { SQLiteDatabase } from 'expo-sqlite';

export type WheelStore = {
  name: string;
  /** 吃過幾次（自己加、還沒吃過的是 0） */
  times: number;
  /** 最近一次吃的日期 YYYY-MM-DD */
  last_date: string | null;
  /** SQLite 的布林是 0/1 */
  custom: number;
  excluded: number;
};

/** 轉盤的候選店家：吃過的店家加上自己加的，常吃的排前面 */
export async function listWheelStores(db: SQLiteDatabase): Promise<WheelStore[]> {
  return db.getAllAsync<WheelStore>(
    `WITH eaten AS (
       SELECT TRIM(store) AS name, COUNT(*) AS times, MAX(date) AS last_date
       FROM meals WHERE TRIM(store) != ''
       GROUP BY TRIM(store)
     ),
     names AS (SELECT name FROM eaten UNION SELECT name FROM wheel_stores)
     SELECT n.name,
       COALESCE(e.times, 0) AS times,
       e.last_date,
       COALESCE(w.custom, 0) AS custom,
       COALESCE(w.excluded, 0) AS excluded
     FROM names n
     LEFT JOIN eaten e ON e.name = n.name
     LEFT JOIN wheel_stores w ON w.name = n.name
     -- 只剩排除標記、紀錄裡已經沒有的店家（例如改了店名）就不列
     WHERE e.name IS NOT NULL OR w.custom = 1
     ORDER BY times DESC, e.last_date DESC, n.name`,
  );
}

export async function addWheelStore(db: SQLiteDatabase, name: string) {
  await db.runAsync(
    `INSERT INTO wheel_stores (name, custom, excluded) VALUES (?, 1, 0)
     ON CONFLICT(name) DO UPDATE SET custom = 1, excluded = 0`,
    name,
  );
}

/** 只刪自己加的；吃過的店家會留在紀錄裡，用排除的 */
export async function removeWheelStore(db: SQLiteDatabase, name: string) {
  await db.runAsync('DELETE FROM wheel_stores WHERE name = ?', name);
}

export async function setWheelStoreExcluded(db: SQLiteDatabase, name: string, excluded: boolean) {
  await db.runAsync(
    `INSERT INTO wheel_stores (name, custom, excluded) VALUES (?, 0, ?)
     ON CONFLICT(name) DO UPDATE SET excluded = excluded.excluded`,
    name,
    excluded ? 1 : 0,
  );
}
