package booking.service;

import booking.model.Booking;

import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

public final class BookingConflictException extends RuntimeException {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    public BookingConflictException(Booking existing, ZoneId officeZone) {
        super("Room " + existing.roomId() + " is already booked by " + existing.bookedBy() + " from "
                + TIME.format(existing.start().atZone(officeZone)) + " to "
                + TIME.format(existing.end().atZone(officeZone)) + " (" + officeZone + ")");
    }
}
