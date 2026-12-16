import type { ReadRequest } from "../shared/read-only-mqtt.ts";

/**
 * Everything this driver can send. Both ask the printer to repeat what it already knows.
 * They match `_request_push_all` and `_request_version` in Bambuddy's bambu_mqtt.py.
 */
export const bambuRequests = (serial: string) =>
  ({
    status: { topic: `device/${serial}/request`, body: () => ({ pushing: { command: "pushall" } }) },
    version: { topic: `device/${serial}/request`, body: () => ({ info: { sequence_id: "0", command: "get_version" } }) },
  }) satisfies Record<string, ReadRequest>;

export const reportTopic = (serial: string): string => `device/${serial}/report`;
