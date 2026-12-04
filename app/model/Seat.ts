interface SeatInput {
    assignee?: { login: string; id: number } | null;
    assigning_team?: { name: string } | null;
    created_at: string;
    last_activity_at: string;
    last_activity_editor: string;
    plan_type: string;
}

export class Seat {
    login: string;
    id: number;
    team: string;
    created_at: string;
    last_activity_at: string;
    last_activity_editor: string;
    plan_type: string;

    constructor(value: unknown) {
        const data = value as SeatInput;
        // Empty string (not a real GitHub login) when there's no assignee, so
        // the issue-#398 self-only filter can never match an assigneeless seat
        // to a logged-in caller. A literal value like 'deprecated' would match
        // a real GitHub user with that login (https://github.com/deprecated).
        this.login = data.assignee ? data.assignee.login : '';
        this.id = data.assignee ? data.assignee.id : 0;
        this.team = data.assigning_team ? data.assigning_team.name : '';
        this.created_at = data.created_at;
        this.last_activity_at = data.last_activity_at;
        this.last_activity_editor = data.last_activity_editor;
        this.plan_type = data.plan_type;
    }
}

export class TotalSeats {
    total_seats: number;
    seats: Seat[];

    constructor(value: unknown) {
        const data = value as { total_seats: number; seats: unknown[] };
        this.total_seats = data.total_seats;
        this.seats = data.seats.map(seat => new Seat(seat));
    }
}