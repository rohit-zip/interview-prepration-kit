package booking.model;

public enum BookingStatus {
    /** The room is held for this slot. */
    CONFIRMED,
    /** Cancelled early enough: no penalty. */
    CANCELLED,
    /** Cancelled close to the start: the slot is freed, but the cancellation counts against the team. */
    LATE_CANCEL
}
