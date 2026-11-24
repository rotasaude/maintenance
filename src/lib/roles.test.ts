import { describe, expect, it } from "vitest";
import { ROLE_LABELS, roleLabel } from "./roles";

// Membership::ROLES do api.
const API_ROLES = [
  "analyst", "billing_clerk", "campaign_manager", "care_regulator", "citizen_verifier", "driver", "endemic_coordinator", "exam_provider",
  "exam_regulator", "health_professional", "lab_releaser", "lab_staff", "municipal_admin", "ombudsman", "ombudsman_responder",
  "ombudsman_staff", "pharmacist", "pharmacy_assistant", "protocol_author", "protocol_publisher", "protocol_reviewer",
  "psychosocial_lead", "psychosocial_staff", "stock_keeper", "surveillance", "tfd_committee", "transport_dispatcher",
  "vector_lab", "viewer", "zoonoses_team"
];

describe("roleLabel", () => {
  it("todo papel do api tem rótulo, sem repetir o código", () => {
    for (const role of API_ROLES) {
      expect(roleLabel(role)).not.toBe(role);
      expect(roleLabel(role)).not.toMatch(/_/);
    }
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([ ...API_ROLES ].sort());
  });

  it("os papéis do 35a e do 35b", () => {
    expect(roleLabel("zoonoses_team")).toBe("Equipe de zoonoses");
    expect(roleLabel("endemic_coordinator")).toBe("Coordenação de vigilância ambiental");
    expect(roleLabel("vector_lab")).toBe("Laboratório de entomologia");
  });

  it("viewer sem o código no rótulo", () => {
    expect(roleLabel("viewer")).toBe("Leitura");
  });

  it("papel desconhecido aparece cru", () => {
    expect(roleLabel("future_role")).toBe("future_role");
  });
});
